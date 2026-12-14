from rest_framework import serializers

from apps.sales.models import AddOn, Package


class PublicPackageSerializer(serializers.ModelSerializer):
    class Meta:
        model = Package
        fields = ["id", "name", "service_type", "base_price", "revision_limit"]


class PublicAddOnSerializer(serializers.ModelSerializer):
    class Meta:
        model = AddOn
        fields = ["id", "name", "price"]
