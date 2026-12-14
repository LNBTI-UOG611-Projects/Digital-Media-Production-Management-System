# Packages and add-ons are no longer removed when deleted: deleted_at is set and the row is kept,
# so the owner can still see and restore them.
# Safe on the shared database: AddFieldIfMissing skips a column that already exists and never drops one.

from django.db import migrations, models

from core.migration_ops import AddFieldIfMissing


class Migration(migrations.Migration):

    dependencies = [
        ('sales', '0002_catalogue_enquiry_review_and_quotations'),
    ]

    operations = [
        AddFieldIfMissing(
            model_name='package',
            name='deleted_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        AddFieldIfMissing(
            model_name='addon',
            name='deleted_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
