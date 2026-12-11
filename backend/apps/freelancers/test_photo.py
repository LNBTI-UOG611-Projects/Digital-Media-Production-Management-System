import shutil
import tempfile
from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User

from .models import FreelancerProfile

URL = "/api/freelancer/profile/photo/"
MEDIA = tempfile.mkdtemp()


def image(size=(800, 600), fmt="JPEG", mode="RGB", exif_gps=False):
    buf = BytesIO()
    img = Image.new(mode, size, {"RGB": (200, 50, 50), "RGBA": (200, 50, 50, 128), "P": 1}[mode])
    kwargs = {}
    if exif_gps:
        exif = Image.Exif()
        exif[0x8825] = {2: (6.0, 55.0, 0.0)}  # GPS latitude
        kwargs["exif"] = exif
    img.save(buf, fmt, **kwargs)
    return SimpleUploadedFile(f"me.{fmt.lower()}", buf.getvalue(), content_type=f"image/{fmt.lower()}")


@override_settings(MEDIA_ROOT=MEDIA)
class ProfilePhotoTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(MEDIA, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.user = User.objects.create_user(username="ruwan", email="ruwan@lova.lk", password="x", role="freelancer")
        self.profile = FreelancerProfile.objects.create(user=self.user, tier="approved")
        self.api = APIClient()
        self.api.force_authenticate(self.user)

    def test_upload_is_squared_resized_and_cleaned(self):
        r = self.api.post(URL, {"photo": image(exif_gps=True)}, format="multipart")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["photo_url"].startswith("http://testserver/media/profile-photos/"))
        self.user.refresh_from_db()
        with Image.open(self.user.photo.path) as saved:
            self.assertEqual((saved.format, saved.size), ("JPEG", (512, 512)))
            self.assertNotIn(0x8825, saved.getexif())  # location removed
        self.assertEqual(self.api.get("/api/freelancer/profile/").data["photo_url"], r.data["photo_url"])
        self.assertEqual(self.api.get("/api/freelancer/portfolio/").data["owner"]["photo_url"], r.data["photo_url"])

    def test_replacing_deletes_the_old_file_and_remove_works(self):
        self.api.post(URL, {"photo": image()}, format="multipart")
        self.user.refresh_from_db()
        first = self.user.photo.path
        self.api.post(URL, {"photo": image(fmt="PNG", mode="RGBA")}, format="multipart")
        self.user.refresh_from_db()
        self.assertNotEqual(self.user.photo.path, first)
        self.assertFalse(Image.os.path.exists(first))
        second = self.user.photo.path
        self.assertEqual(self.api.delete(URL).status_code, 204)
        self.user.refresh_from_db()
        self.assertFalse(self.user.photo)
        self.assertFalse(Image.os.path.exists(second))
        self.assertIsNone(self.api.get("/api/freelancer/profile/").data["photo_url"])

    def test_bad_files_are_refused(self):
        fake = SimpleUploadedFile("me.jpg", b"not an image at all", content_type="image/jpeg")
        self.assertIn("could not read", self.api.post(URL, {"photo": fake}, format="multipart").data["photo"][0])
        self.assertIn("too small", self.api.post(URL, {"photo": image((100, 100))}, format="multipart").data["photo"][0])
        self.assertIn("JPEG, PNG or WebP", self.api.post(URL, {"photo": image(fmt="GIF", mode="P")}, format="multipart").data["photo"][0])
        self.assertIn("Choose a picture", self.api.post(URL, {}, format="multipart").data["photo"][0])
        big = SimpleUploadedFile("big.jpg", b"0" * (5 * 1024 * 1024 + 1), content_type="image/jpeg")
        self.assertIn("5 MB", self.api.post(URL, {"photo": big}, format="multipart").data["photo"][0])
        self.user.refresh_from_db()
        self.assertFalse(self.user.photo)

    def test_blacklisted_and_other_roles(self):
        self.profile.tier = "blacklisted"
        self.profile.save()
        self.assertEqual(self.api.post(URL, {"photo": image()}, format="multipart").status_code, 403)
        owner = APIClient()
        owner.force_authenticate(User.objects.create_user(username="nimal", email="n@lova.lk", password="x", role="owner"))
        self.assertEqual(owner.post(URL, {"photo": image()}, format="multipart").status_code, 403)
