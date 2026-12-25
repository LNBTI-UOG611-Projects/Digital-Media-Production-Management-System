from datetime import date

from django.test import SimpleTestCase, TestCase, override_settings

from apps.chatbot.services.dates import find_date
from apps.chatbot.services.matching import best_match, normalise, threshold, tokens

from .helpers import seed_faqs

# (question as a visitor might type it, the seeded FAQ article id it should find)
SAMPLES = [
    ("What kind of work do you do?", 1),
    ("How many changes can I ask for?", 2),
    ("How long does it take to get the photos?", 3),
    ("Can a freelancer do my voice-over?", 4),
    ("Who will be the presenter for our event?", 4),
    ("How can I pay my invoice?", 5),
    ("When can I download the final files?", 6),
    ("How do I book a shoot with you?", 7),
    ("Is a deposit required?", 9),
    ("Do I have to pay anything upfront?", 9),
    ("When is the remaining balance due?", 10),
    ("How do proofs work?", 11),
    ("How do I approve the photos?", 12),
    ("I need to cancel, can I get a refund?", 13),
    ("Can I move my shoot to another day?", 14),
    ("What time does the studio open?", 15),
    ("Are you open on weekends?", 15),
    ("What is your phone number?", 16),
    ("How do I join as a freelance photographer?", 17),
    ("Do you give discounts for students?", 18),
    ("How long is my quotation valid for?", 20),
    ("Can you come to our venue in Kandy?", 21),
    ("Do you have drone shots?", 27),
    ("I need it urgently", 28),
]
OFF_TOPIC = ["Can I bring my dog to the shoot?", "What's the weather like on Mars?", "asdfgh qwerty", "Do you sell cameras?"]


class MatchingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        seed_faqs()

    def test_sample_questions_find_the_right_article(self):
        wrong = []
        for question, want in SAMPLES:
            match = best_match(question)
            if not match or match.article.pk != want or match.confidence < threshold():
                wrong.append((question, want, match and match.article.pk, match and round(match.confidence, 2)))
        self.assertEqual(wrong, [], "These questions did not reach the right FAQ article above the threshold")

    def test_off_topic_questions_stay_below_the_threshold(self):
        for question in OFF_TOPIC:
            match = best_match(question)
            self.assertTrue(match is None or match.confidence < threshold(), question)

    def test_inactive_articles_are_never_matched(self):
        from apps.chatbot.models import FaqArticle
        FaqArticle.objects.filter(pk=27).update(is_active=False)
        match = best_match("Do you have drone shots?")
        self.assertTrue(match is None or match.article.pk != 27)

    @override_settings(CHATBOT_FAQ_THRESHOLD=0.99)
    def test_threshold_is_configurable(self):
        self.assertEqual(threshold(), 0.99)


class TextTests(SimpleTestCase):
    def test_normalise_and_tokens(self):
        self.assertEqual(normalise("  Voice-Over   PRICES’ "), "voiceover prices'")
        self.assertEqual(tokens("How much are the packages?"), ["package"])
        self.assertIn("price", tokens("What does it cost?"))
        self.assertIn("revision", tokens("Can I ask for edits"))

    def test_find_date(self):
        today = date(2026, 12, 25)  # a Friday
        cases = {
            "is 2027-03-14 free": date(2027, 3, 14), "on 14/03/2027?": date(2027, 3, 14), "14 March": date(2027, 3, 14),
            "March 14th 2027": date(2027, 3, 14), "28th of december": date(2026, 12, 28), "tomorrow": date(2026, 12, 26),
            "today": today, "next monday": date(2026, 12, 28), "on friday": date(2027, 1, 1), "no date here": None,
            "31 February": None,
        }
        for text, want in cases.items():
            self.assertEqual(find_date(text, today), want, text)
