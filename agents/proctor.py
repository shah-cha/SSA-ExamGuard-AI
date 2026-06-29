import logging
import os
from typing import List, Dict, Any

from pydantic import BaseModel

from tools.db import db, TelemetryEvent

# ==============================================================================
# Optional Google ADK
# ==============================================================================

ADK_AVAILABLE = False

try:
    from google.adk.agents import Agent
    ADK_AVAILABLE = True
except ImportError:
    pass

logger = logging.getLogger("ExamGuardAI.ProctorAgent")


# ==============================================================================
# Proctor Output Schema
# ==============================================================================

class ProctorViolation(BaseModel):
    event_type: str
    severity: str
    details: str


# ==============================================================================
# Agent Prompt
# ==============================================================================

PROCTOR_INSTRUCTION = """
You are the Proctor Agent.

You analyze webcam telemetry.

Detect:

- Face Missing
- Multiple Faces
- Head Turned
- Camera Obstruction
- Low Light

Return structured cheating events.
"""


# ==============================================================================
# Manager
# ==============================================================================

class ProctorAgentManager:

    def __init__(self):

        self.agent = None

        if ADK_AVAILABLE:

            try:

                self.agent = Agent(
                    name="ProctorAgent",
                    model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
                    instruction=PROCTOR_INSTRUCTION,
                )

                logger.info("Google ADK Proctor Agent initialized.")

            except Exception:

                logger.exception("Failed to initialize Proctor Agent.")

    # --------------------------------------------------------------------------
    # Vision Evaluation
    # --------------------------------------------------------------------------

    def evaluate_telemetry(
        self,
        session_id: str,
        visual_metrics: Dict[str, Any],
    ) -> List[TelemetryEvent]:

        violations: List[TelemetryEvent] = []

        # ----------------------------------------------------------
        # Camera Obstruction
        # ----------------------------------------------------------

        if visual_metrics.get("camera_obstructed"):

            violations.append(
                TelemetryEvent(
                    event_type="camera_obstruction",
                    severity="critical",
                    details="Camera appears to be completely obstructed.",
                )
            )

        # ----------------------------------------------------------
        # Face Missing
        # ----------------------------------------------------------

        if visual_metrics.get("face_missing"):

            violations.append(
                TelemetryEvent(
                    event_type="face_missing",
                    severity="critical",
                    details="No face detected in webcam.",
                )
            )

        # ----------------------------------------------------------
        # Multiple Faces
        # ----------------------------------------------------------

        if visual_metrics.get("multiple_faces"):

            violations.append(
                TelemetryEvent(
                    event_type="multiple_faces",
                    severity="critical",
                    details=f"{visual_metrics.get('face_count',2)} faces detected.",
                )
            )
                    # ----------------------------------------------------------
        # Head Turned
        # ----------------------------------------------------------

        if visual_metrics.get("head_turned"):

            violations.append(
                TelemetryEvent(
                    event_type="head_turned",
                    severity="warning",
                    details="Candidate appears to be looking away from the screen.",
                )
            )

        # ----------------------------------------------------------
        # Low Light
        # ----------------------------------------------------------

        if visual_metrics.get("low_light"):

            violations.append(
                TelemetryEvent(
                    event_type="low_light",
                    severity="info",
                    details=f"Lighting is poor (brightness={visual_metrics.get('brightness', 0):.1f}).",
                )
            )

        # ----------------------------------------------------------
        # Save all detected violations
        # ----------------------------------------------------------

        for violation in violations:
            db.log_telemetry(session_id, violation)

            logger.warning(
                "Session %s - %s (%s): %s",
                session_id,
                violation.event_type,
                violation.severity,
                violation.details,
            )

        return violations


# ==============================================================================
# Singleton Instance
# ==============================================================================

proctor_agent_manager = ProctorAgentManager()
proctor_agent = proctor_agent_manager.agent