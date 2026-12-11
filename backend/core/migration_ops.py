"""Migration operations that are safe on a database other people already use (our shared Supabase).

AddFieldIfMissing works like migrations.AddField, except:
- If the column already exists (added by a teammate, by hand, or by an earlier copy of the migration),
  it is left as it is. Rows where it is NULL get the field's default, if the field has one and must not be NULL.
- Unapplying the migration never drops the column, so no data is lost. Only Django's model state goes back.
On a fresh database it behaves exactly like AddField.
"""
from django.db import migrations
from django.db.models import NOT_PROVIDED


def _columns(schema_editor, table):
    with schema_editor.connection.cursor() as cursor:
        return {c.name: c for c in schema_editor.connection.introspection.get_table_description(cursor, table)}


class AddFieldIfMissing(migrations.AddField):

    def database_forwards(self, app_label, schema_editor, from_state, to_state):
        model = to_state.apps.get_model(app_label, self.model_name)
        if not self.allow_migrate_model(schema_editor.connection.alias, model):
            return
        field = model._meta.get_field(self.name)
        table = model._meta.db_table
        existing = _columns(schema_editor, table).get(field.column)
        if existing is None:
            super().database_forwards(app_label, schema_editor, from_state, to_state)
            return

        # The column is already there: keep it and its data. Fill gaps the model does not allow.
        if not field.null and field.default is not NOT_PROVIDED:
            default = field.get_default()
            qn = schema_editor.quote_name
            schema_editor.execute(
                f"UPDATE {qn(table)} SET {qn(field.column)} = %s WHERE {qn(field.column)} IS NULL",
                [field.get_db_prep_save(default, schema_editor.connection)],
            )

    def database_backwards(self, app_label, schema_editor, from_state, to_state):
        """Never drop the column: it may hold data, or a teammate's code may already use it."""

    def describe(self):
        return f"Add field {self.name} to {self.model_name} (skipped if the column already exists)"
