from django.db import migrations


def copy_kind(apps, schema_editor):
    """Enquiry.kind (manager bookings) and Enquiry.request_type (client portal) meant the same thing; keep request_type."""
    Enquiry = apps.get_model("sales", "Enquiry")
    for kind in ("booking", "inquiry"):
        Enquiry.objects.filter(kind=kind, request_type="quotation").update(request_type=kind)


class Migration(migrations.Migration):
    """Joins the two 0004 branches and replaces 'kind' with 'request_type'."""

    dependencies = [
        ("sales", "0005_merge_0003_catalogue_deleted_at_0004_enquiry_kind"),
        ("sales", "0004_enquiry_request_type_package"),
    ]

    operations = [
        migrations.RunPython(copy_kind, migrations.RunPython.noop),
        migrations.RemoveField(model_name="enquiry", name="kind"),
    ]
