"""Business rules for the Manager side, as plain functions.

Each function takes model instances, request data and the acting user, checks the rules, writes (inside
transaction.atomic when it writes more than once), calls audit()/notify(), and returns the result.
A broken rule raises apps.manager.exceptions.RuleViolation. Views never decide rules; services never build responses.

Modules: rules (shared definitions), projects, crew, people, jobboard, ops, ratings, clients, quotations, billing, money.
Import the module you need (e.g. `from apps.manager.services import crew`); this package imports nothing itself,
so the dashboard (apps.reports) can use services.rules without import cycles.
"""
