"""
CLI Package for ApexGrid — Motorsport Intelligence & Race Prediction Platform.
Predicting the Race Beyond the Grid.
"""


def main() -> None:
    """Invoke the unified ApexGrid Typer CLI."""
    from apexgrid.cli.typer_app import app

    app()
