import logging
import sys


def configure_logging(level: int = logging.INFO) -> None:
    """Configure clean structured console logging for the monitoring backend."""
    formatter = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    root = logging.getLogger()
    root.setLevel(level)

    if not root.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(formatter)
        root.addHandler(handler)
    else:
        for handler in root.handlers:
            handler.setFormatter(formatter)

    # Keep third-party logs quieter
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
    logging.getLogger("pysnmp").setLevel(logging.WARNING)
