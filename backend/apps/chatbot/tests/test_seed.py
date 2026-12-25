from io import StringIO

from django.core.management import call_command
from django.test import TestCase

from apps.chatbot.models import FaqArticle


class SeedFaqTests(TestCase):
    def test_seed_demo_faqs_adds_then_updates(self):
        call_command("seed_demo", faqs=True, stdout=StringIO())
        self.assertGreaterEqual(FaqArticle.objects.filter(is_active=True).count(), 25)
        self.assertTrue(FaqArticle.objects.exclude(keywords="").exists())
        FaqArticle.objects.filter(pk=1).update(answer="changed")
        out = StringIO()
        call_command("seed_demo", faqs=True, stdout=out)
        self.assertIn("0 added", out.getvalue())
        self.assertNotEqual(FaqArticle.objects.get(pk=1).answer, "changed")
        self.assertEqual(FaqArticle.objects.create(question="q", answer="a").pk, FaqArticle.objects.count())  # sequence moved on
