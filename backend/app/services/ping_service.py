import asyncio
import logging
import platform
import re
import subprocess
from dataclasses import dataclass
from typing import Optional

from icmplib import NameLookupError, SocketPermissionError, async_ping

logger = logging.getLogger(__name__)

RTT_WINDOWS_RE = re.compile(r"time[=<]\s*(\d+(?:\.\d+)?)\s*ms", re.IGNORECASE)
RTT_UNIX_RE = re.compile(r"time=(\d+(?:\.\d+)?)\s*ms", re.IGNORECASE)


@dataclass
class PingResult:
    reachable: bool
    response_time_ms: Optional[float]
    packet_loss_pct: float
    error_message: Optional[str] = None
    is_monitoring_error: bool = False


async def _subprocess_ping(ip_address: str, timeout_seconds: float) -> PingResult:
    """Fallback OS ping utility when unprivileged ICMP sockets are blocked."""
    system = platform.system().lower()
    timeout_ms = max(500, int(timeout_seconds * 1000))
    if system == "windows":
        cmd = ["ping", "-n", "1", "-w", str(timeout_ms), ip_address]
    else:
        cmd = ["ping", "-c", "1", "-W", str(max(1, int(timeout_seconds))), ip_address]

    def _run() -> PingResult:
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=timeout_seconds + 2.0,
                check=False,
            )
            output = (proc.stdout or "") + "\n" + (proc.stderr or "")
            if proc.returncode == 0:
                match = RTT_WINDOWS_RE.search(output) or RTT_UNIX_RE.search(output)
                rtt = float(match.group(1)) if match else 1.0
                return PingResult(
                    reachable=True,
                    response_time_ms=round(rtt, 2),
                    packet_loss_pct=0.0,
                )
            return PingResult(
                reachable=False,
                response_time_ms=None,
                packet_loss_pct=100.0,
                error_message="ICMP Echo timeout or host unreachable.",
                is_monitoring_error=False,
            )
        except Exception as exc:
            return PingResult(
                reachable=False,
                response_time_ms=None,
                packet_loss_pct=100.0,
                error_message=f"Ping execution error: {exc}",
                is_monitoring_error=True,
            )

    return await asyncio.to_thread(_run)


async def ping_host(ip_address: str, timeout_seconds: float = 2.0) -> PingResult:
    """Send an ICMP echo request to ip_address and measure response latency."""
    try:
        host = await async_ping(
            ip_address,
            count=1,
            timeout=timeout_seconds,
            privileged=False,
        )
        if host.is_alive:
            return PingResult(
                reachable=True,
                response_time_ms=round(float(host.avg_rtt), 2),
                packet_loss_pct=round(float(host.packet_loss) * 100.0, 1),
            )
        return PingResult(
            reachable=False,
            response_time_ms=None,
            packet_loss_pct=100.0,
            error_message="No ICMP echo reply received within timeout.",
            is_monitoring_error=False,
        )
    except SocketPermissionError:
        logger.debug("ICMP socket permission denied; falling back to OS ping for %s", ip_address)
        return await _subprocess_ping(ip_address, timeout_seconds)
    except NameLookupError as exc:
        return PingResult(
            reachable=False,
            response_time_ms=None,
            packet_loss_pct=100.0,
            error_message=f"Address resolution failed: {exc}",
            is_monitoring_error=True,
        )
    except Exception as exc:
        logger.warning("Unexpected ICMP error for %s: %s", ip_address, exc)
        return PingResult(
            reachable=False,
            response_time_ms=None,
            packet_loss_pct=100.0,
            error_message=f"ICMP monitoring error: {exc}",
            is_monitoring_error=True,
        )
