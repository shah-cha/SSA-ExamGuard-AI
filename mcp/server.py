import logging
from tools.db import db, TelemetryEvent

logger = logging.getLogger("ExamGuardAI.MCPServer")

# Import FastMCP if available, otherwise define a stub to prevent import crashes
MCP_AVAILABLE = False
try:
    from mcp.server.fastmcp import FastMCP
    mcp = FastMCP("ExamGuardAI")
    MCP_AVAILABLE = True
    logger.info("FastMCP Server initialized.")
except ImportError:
    # Stub class to replicate FastMCP interface for code robustness
    class FastMCPStub:
        def __init__(self, name: str):
            self.name = name
        def tool(self):
            def decorator(func):
                return func
            return decorator
    mcp = FastMCPStub("ExamGuardAI")
    logger.warning("mcp SDK is not available. Running with FastMCP mock stubs.")

@mcp.tool()
def add_manual_flag(session_id: str, event_type: str, details: str) -> str:
    """
    Manually injects an integrity violation event into an exam session.
    
    Args:
        session_id: The ID of the student exam session (e.g. sess_123456)
        event_type: Type of violation (e.g., manual_flag, phone_use, talking)
        details: Extra context describing the flag
    """
    session = db.get_session(session_id)
    if not session:
        return f"Error: Exam session '{session_id}' not found."
    
    event = TelemetryEvent(
        event_type=event_type,
        severity="critical",
        details=f"Manual Proctor Flag: {details}"
    )
    db.log_telemetry(session_id, event)
    logger.info(f"MCP logged manual flag '{event_type}' on session {session_id}")
    return f"Success: Logged manual flag '{event_type}' to session {session_id}."

@mcp.tool()
def query_session_telemetry(session_id: str) -> str:
    """
    Retrieves the raw audit logs and visual anomalies for a student's session.
    
    Args:
        session_id: The ID of the student exam session
    """
    session = db.get_session(session_id)
    if not session:
        return f"Error: Exam session '{session_id}' not found."
        
    events = db.get_telemetry(session_id)
    if not events:
        return f"Session {session_id} has no telemetry logs."
        
    result = []
    for e in events:
        result.append(f"[{e.timestamp.strftime('%H:%M:%S')}] {e.event_type} ({e.severity}): {e.details}")
    return "\n".join(result)

@mcp.tool()
def fetch_risk_history(session_id: str) -> str:
    """
    Retrieves the chronological risk scores and justifications calculated for a session.
    
    Args:
        session_id: The ID of the student exam session
    """
    session = db.get_session(session_id)
    if not session:
        return f"Error: Exam session '{session_id}' not found."
        
    reports = session.risk_reports
    if not reports:
        return f"Session {session_id} has no risk reports generated yet."
        
    result = []
    for r in reports:
        result.append(f"[{r.timestamp.strftime('%H:%M:%S')}] Score: {r.risk_score:.1f} | Category: {r.risk_category} | Reasoning: {r.reasoning}")
    return "\n".join(result)
