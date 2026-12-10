# Manager side: how the code is laid out

Everything the Manager (and the owner) sees under `/manager` in the app and `/api/manager/` in the API.

## Layers

```
 backend/apps/<shared apps>/models.py     Models and their own clean() rules (owned by each app; full_clean() runs them)
        │
        ▼
 backend/apps/manager/services/*.py       Business rules as plain functions: check, write (transaction.atomic),
        │   rules.py  ← shared rules       audit(), notify(). A broken rule raises RuleViolation. No HTTP here.
        ▼
 backend/apps/manager/views/*.py          DRF ViewSets: find the row, call a service, return a serializer's output
 backend/apps/manager/serializers.py      Read shapes (raw values, so the JSON never changes by accident)
 backend/apps/manager/filters.py          ?status=, ?q= … (django-filter), with the API's own defaults
 backend/apps/manager/urls.py             One DefaultRouter (no root view, no .json suffixes)
 backend/apps/manager/exceptions.py       RuleViolation + the DRF exception handler (same 400/403/404 bodies as always)
        │
        ▼  HTTP /api/manager/…
 frontend/lib/api.ts                      apiGet / apiPost / apiPatch / apiDelete; ApiError with per-field messages
        │
        ▼
 frontend/lib/useApi.ts                   useApi(path) loads, useAction() runs a change
 frontend/lib/useResource.ts              useResource("equipment"): list + create/update/remove/action, refetches
        │
        ▼
 frontend/components/ui/*                 DataTable, FormModal, ConfirmModal, Modal, Form, State, Badge, Btn…
 frontend/components/manager/*            The pages, built from the pieces above
 frontend/app/manager/**/page.tsx         Routes: each one just renders a components/manager page
```

The dashboard (`/api/manager/dashboard/`) lives in `apps/reports` and imports its shared definitions
(active bookings, finished stages, the quality-control queue, overdue equipment) from `services/rules.py`.

## Where a new rule goes

| The rule is about…                                    | Put it in                                                  |
|-------------------------------------------------------|------------------------------------------------------------|
| one model's own data, always true (e.g. no overlap)   | that model's `clean()` (shared app: ask its owner first)   |
| used in more than one place (role types, tiers, locks)| `services/rules.py`, then import it where needed           |
| one operation (e.g. "a quotation must be sent first") | the service function for that operation                    |
| what a page shows (a computed flag in a response)     | the serializer, calling a helper from the service          |

Raise a broken rule like this. The handler turns it into the response, so a view never builds one for an error:

```python
raise RuleViolation("This project is cancelled.", code="archived")              # 400 {"detail": "..."}
raise RuleViolation("Choose deposit or final.", field="type", code="bad_type")   # 400 {"type": "..."}
raise RuleViolation("Only the owner can ...", status=403, code="owner_only")     # 403 {"detail": "..."}
```

Every change must also call `audit(actor, ...)`, plus `notify(...)` or `notify_many(...)` for anyone affected,
inside the same `transaction.atomic()` block as the write.

## Adding a resource end to end (about 10 lines each side)

Example: studios, with `GET/POST /api/manager/studios/` and `PATCH /api/manager/studios/<pk>/`.

```python
# services/ops.py
def add_studio(data, actor):
    need(data, "name")
    with transaction.atomic():
        s = Studio.objects.create(name=text(data, "name", max_len=100), type=data.get("type", "video"))
        audit(actor, f"added studio {s.name}", f"studio {s.id}")
    return s

# serializers.py
class StudioRowSerializer(RawModelSerializer):
    class Meta: model = Studio; fields = ("id", "name", "type", "hourly_rate")

# views/ops.py
class StudioViewSet(ManagerViewSet):
    queryset = Studio.objects.all()
    def list(self, request): return Response({"results": StudioRowSerializer(Studio.objects.order_by("name"), many=True).data})
    def create(self, request): return Response({"id": ops.add_studio(request.data, request.user).id}, status=201)

# urls.py
router.register("studios", StudioViewSet, basename="manager-studio")
```

```tsx
// components/manager/StudiosPage.tsx
const studios = useResource<{ results: Studio[] }>("studios");
<DataTable label="Studios" rows={studios.data?.results} rowKey={(s) => s.id} loading={studios.loading} error={studios.error}
  onRetry={studios.reload} empty="No studios yet." columns={[{ key: "name", header: "Studio", render: (s) => s.name }]} />
{adding && <FormModal title="Add studio" fields={[{ name: "name", label: "Name", required: true }]}
  onSubmit={(v) => studios.create(v)} onDone={() => setAdding(false)} onClose={() => setAdding(false)} />}
```

Then add tests in `backend/apps/manager/tests/`: the happy path, each RuleViolation, and an employee getting 403.

## Conventions

- **Same JSON forever.** Serializers subclass `RawModelSerializer`, so values pass through untouched: Decimals render as
  numbers and datetimes as UTC. A plain ModelSerializer would send strings and local times, which would break the pages.
  `tests/test_exception_handler.py` checks this.
- **Only the methods you write exist.** ViewSets define `list`, `create`, `retrieve`, `partial_update` and `destroy`
  themselves, so no PUT or unwanted DELETE appears. Custom operations use `@action` with a `url_path`.
- **Archive before delete.** Hard delete is allowed only where nothing references the row (tasks, call sheets,
  unreferenced roles). Everything else changes a status and keeps a reason.
- **Locked after delivery.** `rules.ensure_unlocked(project)` guards roles, crew and money from Delivered onwards;
  `rules.ensure_not_archived(project)` guards everything on closed or cancelled projects.
- **Destructive buttons** open `ConfirmModal`; pass `reason={{ label: "Reason" }}` when the API needs one.

## Notes for the other members: notifications, profile, audit log (Dec 2026)

**Notifications.** There is one API for every role: `/api/notifications/`. It is **Nimz's** (`feature/Nimz`, commit
`7d0930a`). This branch carries identical copies of those files so they merge cleanly: `apps/notifications/{models,
serializers,urls,views,tests}.py`, migration `notifications/0002_notification_details`, `core/notify.py`, and the email
block in `settings.py`. **Run `python manage.py migrate`** to get it. It adds `kind`, `title`, `link` and `emailed_at`, all with defaults.
- To send one, call `core.notify.notify(users, message, title=, kind=, link=, email=)`. In the Manager services,
  `common.notify()` and `notify_many()` now pass through to it and take the same keyword arguments. Inactive users are skipped.
- Give a `link` (a frontend path such as `/employee/schedule`). The bell then opens that page when someone clicks the item.

**Layout: the shared sidebar shell (`components/shared/DashboardShell`, from develop).** Each role's menu is in
`lib/nav-config.ts`. The shell takes two optional props, so any role can add the bell and a profile link:
- `headerExtras={<NotificationBell allHref="/<role>/notifications" />}` adds the notification bell
  (`components/dashboard/NotificationBell`). It shows the unread count and the latest items, with mark one / mark all
  as read, and polls every 60 s while the tab is visible.
- `profileHref="/<role>/profile"` adds *Profile & settings* to the account menu.
- Wrap the layout in `components/dashboard/RequireRole` to send signed-out users to /login and other roles home.
  See `app/manager/layout.tsx`.
- Those links need two one-line routes per role:
  - `app/<role>/notifications/page.tsx` renders `components/notifications/NotificationsPage`
  - `app/<role>/profile/page.tsx` renders `components/account/ProfilePage`

**Two API clients.** `lib/api.ts` + `lib/useApi.ts` are develop's (owner, freelancer). The manager and the shared
profile / notifications pages use `lib/apiClient.ts` + `lib/useApiClient.ts` (per-field message lists, `useAction`).
- Yogya's `components/shared/UserMenu` and `LogoutButton` (on `feature/Yogya`) do the same job for the freelancer
  shell. We should agree on keeping one of them.

**Profile.** `PATCH /api/auth/me/` (name, phone) now trims values, refuses a blank first name and checks the phone
format. The new endpoint is `POST /api/auth/change-password/ {current_password, new_password}`. It uses Django's
password rules and leaves the user signed in.

**Session.** `updateSession()` and `clearSession()` now re-render every `useSession()` user. Other tabs are updated too,
so after signing out in one tab the others go to the login page.

**Audit log** (`GET /api/manager/audit/`, owner and manager only). It shows overrides, cancellations, deletes and
decisions, and filters by `?action=`, `?project=`, `?from=` and `?to=`. There is **no schema change**: the kind and the
reason are read from the wording of the `AuditLog.action` sentence (`services/audit.py`, `KINDS`). If you write audit rows:
- Use `"<what happened>: <reason>"` when there is a reason.
- Use `entity="project <id>"` for anything that belongs to a project. That is how the project filter finds it.
