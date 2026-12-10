from apps.accounts.models import User
from apps.clients.models import Client, ClientContact
from apps.projects.models import Project
from apps.reports.models import AuditLog

from .base import EditCase

PERSON = {"first_name": "Nimal", "last_name": "Perera", "email": "Nimal@Example.com", "phone": "0771234567"}


class ClientTests(EditCase):
    def test_create_individual_with_contact(self):
        r = self.post("clients/", {"client_type": "individual", "contact": PERSON})
        self.assertEqual(r.status_code, 201)
        c = Client.objects.get(pk=r.data["id"])
        u = c.contacts.get().user
        self.assertEqual((u.email, u.role, u.has_usable_password()), ("nimal@example.com", "client", False))
        self.assertEqual(self.get(f"clients/{c.id}/").data["name"], "Nimal Perera")
        self.assertTrue(AuditLog.objects.filter(entity=f"client {c.id}").exists())

    def test_create_validation(self):
        self.assertIn("contact", self.post("clients/", {"client_type": "individual"}).data)
        self.assertIn("company_name", self.post("clients/", {"client_type": "company"}).data)
        self.assertIn("client_type", self.post("clients/", {"client_type": "alien"}).data)
        self.post("clients/", {"client_type": "individual", "contact": PERSON})
        self.assertIn("contact.email", self.post("clients/", {"client_type": "individual", "contact": PERSON}).data)

    def test_list_search_and_projects(self):
        self.post("clients/", {"client_type": "company", "company_name": "Blue Ocean", "contact": PERSON})
        names = [c["name"] for c in self.get("clients/?q=nimal").data["results"]]
        self.assertEqual(names, ["Blue Ocean"])
        d = self.get(f"clients/{self.company.id}/").data
        self.assertEqual({p["title"] for p in d["projects"]}, {"Small", "Large"})

    def test_edit(self):
        r = self.patch(f"clients/{self.company.id}/", {"company_name": "Test Company Ltd", "address": "Colombo 3"})
        self.assertEqual(r.status_code, 200)
        self.company.refresh_from_db()
        self.assertEqual(self.company.company_name, "Test Company Ltd")
        self.assertIn("company_name", self.patch(f"clients/{self.company.id}/", {"company_name": " "}).data)

    def test_archive_needs_finished_projects_and_hides_the_client(self):
        r = self.post(f"clients/{self.company.id}/archive/")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Small", r.data["detail"])
        Project.objects.update(stage="cancelled")
        self.assertEqual(self.post(f"clients/{self.company.id}/archive/").data["status"], "archived")
        self.assertEqual(self.get("clients/").data["results"], [])
        self.assertEqual(len(self.get("clients/?status=archived").data["results"]), 1)
        self.assertEqual(self.get("projects/clients/").data["results"], [])
        self.assertEqual(self.post("projects/", {"client": self.company.id, "title": "X"}).status_code, 400)
        self.assertEqual(self.patch(f"clients/{self.company.id}/", {"address": "x"}).status_code, 400)
        self.assertEqual(self.post(f"clients/{self.company.id}/archive/", {"archive": False}).data["status"], "active")

    def test_employee_gets_403(self):
        emp = self.employee("emp")
        self.assertEqual(self.get("clients/", user=emp).status_code, 403)
        self.assertEqual(self.post("clients/", {"client_type": "company", "company_name": "X"}, user=emp).status_code, 403)
        self.assertEqual(self.post(f"clients/{self.company.id}/archive/", user=emp).status_code, 403)


class ContactTests(EditCase):
    def test_add_edit_remove_company_contacts(self):
        r = self.post(f"clients/{self.company.id}/contacts/", {**PERSON, "position": "Marketing lead"})
        self.assertEqual(r.status_code, 201)
        second = self.post(f"clients/{self.company.id}/contacts/", {**PERSON, "email": "kamala@example.com", "first_name": "Kamala"})
        self.assertEqual(second.status_code, 201)
        r = self.patch(f"contacts/{r.data['id']}/", {"position": "Director", "phone": "0710000000"})
        self.assertEqual((r.status_code, r.data["position"], r.data["phone"]), (200, "Director", "0710000000"))
        self.assertIn("email", self.patch(f"contacts/{r.data['id']}/", {"email": "kamala@example.com"}).data)
        self.assertEqual(self.delete(f"contacts/{second.data['id']}/").status_code, 204)
        self.assertEqual(User.objects.get(pk=second.data["user_id"]).status, "inactive")  # account kept, cannot sign in
        self.assertEqual(ClientContact.objects.filter(client=self.company).count(), 1)

    def test_individual_has_exactly_one_contact(self):
        c = Client.objects.get(pk=self.post("clients/", {"client_type": "individual", "contact": PERSON}).data["id"])
        self.assertEqual(self.post(f"clients/{c.id}/contacts/", {**PERSON, "email": "two@example.com"}).status_code, 400)
        self.assertEqual(self.delete(f"contacts/{c.contacts.get().id}/").status_code, 400)

    def test_employee_gets_403(self):
        emp = self.employee("emp")
        self.assertEqual(self.post(f"clients/{self.company.id}/contacts/", PERSON, user=emp).status_code, 403)
