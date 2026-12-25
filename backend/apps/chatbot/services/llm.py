"""The one place a language model could be plugged in later. Today the chatbot is rule-based and this returns None.

The engine calls generate_reply() only when the rules and the FAQ found no answer. To use a model, implement it here
(read the key from settings/env, never hard-code it) and keep these rules:
- answer only from `candidates` (the closest FAQ articles) and say so when they do not cover the question;
- never confirm a booking, date, price or discount: the studio confirms those;
- never name freelancers or reveal another person's data (`user` is who is asking; personal lookups stay in answers.py).
Return the reply text, or None to fall back to the rule-based "I'm not sure" reply and the offer of a person.
"""


def generate_reply(text: str, *, candidates: list, user) -> str | None:
    return None
