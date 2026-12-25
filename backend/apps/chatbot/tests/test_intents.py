from django.test import SimpleTestCase

from apps.chatbot.services import intents
from apps.chatbot.services.intents import detect_intent

CASES = {
    intents.GREETING: ["Hi", "hello there", "Good morning!", "Ayubowan"],
    intents.THANKS: ["Thanks!", "thank you so much", "cheers, that was a great help"],
    intents.TALK_TO_HUMAN: ["Can I talk to a person?", "I want to speak with someone", "human", "please call me back",
                            "Talk to a person"],
    intents.INVOICE_BALANCE: ["What is my balance?", "how much do I owe", "Is my invoice paid?", "My invoice balance"],
    intents.DELIVERABLE_STATUS: ["Where are my photos?", "when will my video be ready", "My photos and videos status",
                                 "Is my final link ready?"],
    intents.PROJECT_STATUS: ["What's the status of my project?", "how is my booking going", "My project status",
                             "show my projects"],
    intents.AVAILABILITY: ["Are you available on 14 March?", "is next friday free", "Check a date", "any slots in May?"],
    intents.START_ENQUIRY: ["I want to book a photo shoot", "Start an enquiry", "I'd like a quote", "can we hire you for our launch",
                            "get a quote"],
    intents.PACKAGES_PRICING: ["Packages and prices", "How much is a corporate video?", "compare two packages",
                               "what add-ons do you have", "Basic Photo Shoot vs Event Coverage"],
}

# Questions that must NOT be taken by a rule, so the FAQ answers them instead.
FAQ_QUESTIONS = ["How do I pay?", "How much is the deposit?", "How many revisions are included?",
                 "When do I get the final files?", "How does booking work?", "What are your opening hours?",
                 "Can I bring my dog to the shoot?", "I want to change my booking", "How do I contact you?",
                 "Do you have free open roles for freelancers?"]


class IntentRuleTests(SimpleTestCase):
    def test_each_rule_intent(self):
        for want, messages in CASES.items():
            for text in messages:
                with self.subTest(text=text):
                    self.assertEqual(detect_intent(text), want)

    def test_general_questions_fall_through_to_the_faq(self):
        for text in FAQ_QUESTIONS:
            with self.subTest(text=text):
                self.assertIsNone(detect_intent(text))

    def test_long_messages_are_not_greetings(self):
        self.assertNotEqual(detect_intent("hi, can you tell me about the refund rules for a cancelled shoot"), intents.GREETING)

    def test_every_rule_names_a_known_intent(self):
        for rule in intents.RULES:
            self.assertIn(rule.intent, intents.ALL_INTENTS)
