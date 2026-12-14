from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('sales', '0002_member1_fields'),
    ]

    operations = [
        migrations.AddField(
            model_name='enquiry',
            name='kind',
            field=models.CharField(choices=[('quotation', 'Quotation request'), ('booking', 'Booking'), ('inquiry', 'General inquiry')], db_default='quotation', default='quotation', max_length=20),
        ),
    ]
