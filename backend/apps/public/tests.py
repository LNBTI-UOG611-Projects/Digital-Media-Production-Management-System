from decimal import Decimal

from rest_framework.test import APITestCase

from apps.sales.models import AddOn, Package


class PublicCatalogueTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.premium = Package.objects.create(name="Premium", base_price=Decimal("500000"), revision_limit=3)
        cls.basic = Package.objects.create(name="Basic", base_price=Decimal("50000"), revision_limit=2)
        cls.drone = AddOn.objects.create(name="Drone footage", price=Decimal("40000"))

    def test_packages_listed_cheapest_first_without_sign_in(self):
        res = self.client.get("/api/public/packages/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual([p["name"] for p in res.json()], ["Basic", "Premium"])
        self.assertEqual(set(res.json()[0]), {"id", "name", "service_type", "base_price", "revision_limit"})

    def test_archived_packages_are_not_offered(self):
        Package.objects.create(name="Old", base_price=Decimal("1000"), is_active=False)
        self.assertNotIn("Old", [p["name"] for p in self.client.get("/api/public/packages/").json()])

    def test_package_detail(self):
        res = self.client.get(f"/api/public/packages/{self.basic.pk}/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["base_price"], "50000.00")

    def test_addons_listed(self):
        res = self.client.get("/api/public/addons/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), [{"id": self.drone.pk, "name": "Drone footage", "price": "40000.00"}])

    def test_bad_token_is_ignored(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer not-a-real-token")
        self.assertEqual(self.client.get("/api/public/packages/").status_code, 200)

    def test_read_only(self):
        self.assertEqual(self.client.post("/api/public/packages/", {"name": "X", "base_price": "1"}).status_code, 405)
        self.assertEqual(self.client.delete(f"/api/public/addons/{self.drone.pk}/").status_code, 405)
