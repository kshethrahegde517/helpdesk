def visible_catalog(item, tenant_id: int | None) -> bool:
    """A catalog item is usable by a company if it is shared or belongs to that company."""
    return item.tenant_id is None or item.tenant_id == tenant_id
