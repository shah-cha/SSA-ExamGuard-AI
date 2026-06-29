import logging
import os
from typing import List, Dict, Any
from datetime import datetime
from tools.db import db, TelemetryEvent

# Try to import Google ADK components
ADK_AVAILABLE = False
try:
    from google.adk.agents import Agent
    ADK_AVAILABLE = True
except ImportError:
    pass

logger = logging.getLogger("ExamGuardAI.StudentMonitoringAgent")

STUDENT_AGENT_INSTRUCTION = """
You are the Student Monitoring Agent. 
Your role is to capture browser activity events and device state transitions.
Analyze events like tab switching, fullscreen exit, or hardware permission modifications,
and translate them into formatted system integrity events.
"""

class StudentMonitoringAgentManager:
    def __init__(self):
        self.agent = None
        if ADK_AVAILABLE:
            try:
                self.agent = Agent(
                    name="StudentMonitoringAgent",
                    model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
                    instruction=STUDENT_AGENT_INSTRUCTION
                )
                logger.info("Google ADK Student Monitoring Agent created.")
            except Exception as e:
                logger.error(f"Failed to create Student Monitoring Agent: {e}")

    def evaluate_browser_event(self, session_id: str, event_type: str, details: str) -> TelemetryEvent:
        """
        Processes standard browser telemetry (tab switches, exit fullscreen, loss of focus, permissions)
        and maps them to system anomalies.
        """
        severity = "warning"
        
        # Determine severity based on event type
        if event_type == "fullscreen_exit":
            severity = "critical"
        elif event_type == "permission_denied":
            severity = "critical"
        elif event_type == "focus_lost":
            severity = "warning"
        elif event_type == "tab_switch":
            severity = "warning"
        else:
            severity = "info"

        event = TelemetryEvent(
            event_type=event_type,
            severity=severity,
            details=details
        )

        # Log to in-memory database
        db.log_telemetry(session_id, event)
        logger.warning(f"Session {session_id} - Browser anomaly flagged: {event_type} ({severity}) - {details}")
        
        return event

# Singleton instance of Student Monitoring Agent Manager
student_monitoring_manager = StudentMonitoringAgentManager()
student_monitoring_agent = student_monitoring_manager.agent
