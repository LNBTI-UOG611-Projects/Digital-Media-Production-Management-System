import json

from django.conf import settings

from apps.accounts.models import User
from apps.chatbot.models import FaqArticle

SEED = settings.BASE_DIR / "core" / "seed" / "seed_data.json"


def seed_faqs():
    """The real FAQ articles from core/seed/seed_data.json, so tests check what the demo actually answers."""
    rows = json.loads(SEED.read_text(encoding="utf-8"))["tables"]["faq_article"]
    return FaqArticle.objects.bulk_create(FaqArticle(**row) for row in rows)


def make(username, role, **kw):
    return User.objects.create_user(username=username, email=f"{username}@lova.lk", password="Lova@1234", role=role, **kw)
