"""Rate limits for the public chat endpoints (DRF throttling; rates in settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]).

chat_message: messages per session and IP address, so one chat cannot flood the bot.
chat_ip:      messages per IP address across all sessions, so opening new chats does not get around the limit.
chat_session: new sessions per IP address.
"""
from rest_framework.throttling import SimpleRateThrottle


class ChatMessageThrottle(SimpleRateThrottle):
    scope = "chat_message"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": f"{view.kwargs.get('pk')}:{self.get_ident(request)}"}


class ChatIPThrottle(SimpleRateThrottle):
    scope = "chat_ip"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class ChatSessionThrottle(ChatIPThrottle):
    scope = "chat_session"
