"""Profile picture for the signed-in freelancer.

POST   /api/freelancer/profile/photo/   multipart form with a "photo" file (JPEG, PNG or WebP, up to 5 MB)
DELETE /api/freelancer/profile/photo/

The upload is checked with Pillow, turned the right way up, cropped to a centred square, resized to 512x512
and saved as a JPEG. Saving a new image drops the original's metadata (such as GPS location in phone photos).
"""
import uuid
from io import BytesIO

from django.core.files.base import ContentFile
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework import status
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.reports import audit
from core.permissions import IsFreelancer

from .models import FreelancerProfile

MAX_BYTES = 5 * 1024 * 1024
MIN_SIDE = 200
SIZE = 512
FORMATS = {"JPEG", "PNG", "WEBP"}
Image.MAX_IMAGE_PIXELS = 40_000_000  # refuse absurdly large images (decompression bombs)


def photo_url(request, user):
    return request.build_absolute_uri(user.photo.url) if user.photo else None


def _error(message, code=status.HTTP_400_BAD_REQUEST):
    return Response({"photo": [message]}, status=code)


def process(upload) -> bytes:
    """Return the cleaned 512x512 JPEG, or raise ValueError with a message for the user."""
    try:
        with Image.open(upload) as probe:
            fmt = probe.format
            probe.verify()  # catches truncated or fake files
        upload.seek(0)
        with Image.open(upload) as img:
            img.load()
            if fmt not in FORMATS:
                raise ValueError("Use a JPEG, PNG or WebP image.")
            img = ImageOps.exif_transpose(img)  # phone photos store their rotation separately
            if min(img.size) < MIN_SIDE:
                raise ValueError(f"The picture is too small. Use one at least {MIN_SIDE}×{MIN_SIDE} pixels.")
            if img.mode in ("RGBA", "LA", "P"):
                img = img.convert("RGBA")
                background = Image.new("RGB", img.size, (255, 248, 240))  # the site's ivory, behind transparent parts
                background.paste(img, mask=img.split()[-1])
                img = background
            else:
                img = img.convert("RGB")
            img = ImageOps.fit(img, (SIZE, SIZE), Image.Resampling.LANCZOS, centering=(0.5, 0.4))
            out = BytesIO()
            img.save(out, "JPEG", quality=88, optimize=True)
            return out.getvalue()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, SyntaxError):
        raise ValueError("We could not read that file as a picture. Try a JPEG or PNG.")


class ProfilePhotoView(APIView):
    permission_classes = [IsFreelancer]
    parser_classes = [MultiPartParser]

    def _allowed(self, request):
        profile = FreelancerProfile.objects.filter(user=request.user).first()
        return profile is not None and profile.tier != FreelancerProfile.Tier.BLACKLISTED

    def post(self, request):
        if not self._allowed(request):
            return Response({"detail": "Your account cannot change its profile picture."}, status=status.HTTP_403_FORBIDDEN)
        upload = request.FILES.get("photo")
        if upload is None:
            return _error("Choose a picture to upload.")
        if upload.size > MAX_BYTES:
            return _error("The picture is larger than 5 MB. Choose a smaller one.")
        try:
            data = process(upload)
        except ValueError as e:
            return _error(str(e))

        user = request.user
        old = user.photo.name if user.photo else None
        user.photo.save(f"{user.pk}-{uuid.uuid4().hex[:12]}.jpg", ContentFile(data), save=False)
        user.save(update_fields=["photo"])
        if old:
            user.photo.storage.delete(old)
        audit.record(user, "changed their profile picture", "profile photo")
        return Response({"photo_url": photo_url(request, user)})

    def delete(self, request):
        if not self._allowed(request):
            return Response({"detail": "Your account cannot change its profile picture."}, status=status.HTTP_403_FORBIDDEN)
        user = request.user
        if user.photo:
            name = user.photo.name
            user.photo = ""
            user.save(update_fields=["photo"])
            user.photo.storage.delete(name)
            audit.record(user, "removed their profile picture", "profile photo")
        return Response(status=status.HTTP_204_NO_CONTENT)
