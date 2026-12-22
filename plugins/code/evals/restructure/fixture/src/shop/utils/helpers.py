def parse_lines(text: str) -> tuple[tuple[str, int], ...]:
    """Read order lines written as `name=cents`, one per line."""
    pairs = (line.split("=", 1) for line in text.splitlines() if line)
    return tuple((name, int(cents)) for name, cents in pairs)


def format_money(cents: int) -> str:
    return f"{cents // 100}.{cents % 100:02d}"


def invoice_email(customer: str, total: str) -> str:
    return f"Dear {customer}, your invoice comes to {total}."
