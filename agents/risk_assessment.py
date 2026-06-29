import logging
import os
import json
from typing import List, Dict, Any, Optional
from datetime import datetime
from pydantic import BaseModel, Field
from tools.db import db, TelemetryEvent, RiskVerdict

# Try to import Google ADK and GenAI components
ADK_AVAILABLE = False
GENAI_AVAILABLE = False

try:
    from google.adk.agents import Agent
    ADK_AVAILABLE = True
except ImportError:
    pass

try:
    from google import genai
    from google.genai import types
    GENAI_AVAILABLE = True
except ImportError:
    pass

logger = logging.getLogger("ExamGuardAI.RiskAssessmentAgent")

class CheatingAssessment(BaseModel):
    risk_score: float = Field(..., description="Cheating risk score from 0.0 to 100.0 representing probability of academic dishonesty.")
    risk_category: str = Field(..., description="Classification category: Low, Medium, High, or Critical.")
    reasoning: str = Field(..., description="Detailed cognitive explanation of the assessment based on telemetry frequency and severity.")

RISK_AGENT_INSTRUCTION = """
You are the Risk Assessment Agent.
You analyze candidate visual and browser telemetry logs to calculate a comprehensive risk rating.
Determine if the candidate is cheating and justify your answer based on log patterns.
"""

class RiskAssessmentAgentManager:
    def __init__(self):
        self.agent = None
        self.client = None
        self.api_key = os.getenv("GEMINI_API_KEY")
        self.model_name = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

        if ADK_AVAILABLE:
            try:
                self.agent = Agent(
                    name="RiskAssessmentAgent",
                    model=self.model_name,
                    instruction=RISK_AGENT_INSTRUCTION
                )
                logger.info("Google ADK Risk Assessment Agent created.")
            except Exception as e:
                logger.error(f"Failed to create Risk Assessment Agent: {e}")

        if GENAI_AVAILABLE and self.api_key:
            try:
                self.client = genai.Client(api_key=self.api_key)
                logger.info("Google GenAI client initialized for Risk Assessment.")
            except Exception as e:
                logger.error(f"Failed to initialize Google GenAI Client: {e}")

    def run_assessment(self, session_id: str) -> RiskVerdict:
        """
        Gathers telemetry logs from the database, runs a weighted risk calculator,
        and optionally uses Gemini models to make a refined academic integrity assessment.
        """
        session = db.get_session(session_id)
        if not session:
            logger.error(f"Session {session_id} not found for risk assessment.")
            return RiskVerdict(risk_score=0.0, risk_category="Low", reasoning="No active session found.")

        violations = session.violations
        if not violations:
            verdict = RiskVerdict(
                risk_score=0.0,
                risk_category="Low",
                reasoning="No visual or browser anomalies recorded during this exam session."
            )
            db.add_risk_report(session_id, verdict)
            return verdict

        # 1. Base Weighted Score Calculation
        score = 0.0
        details_list = []
        for v in violations:
            weight = 0.0
            if v.severity.lower() == "critical":
                weight = 25.0
            elif v.severity.lower() == "warning":
                weight = 10.0
            elif v.severity.lower() == "info":
                weight = 2.0
            score += weight
            details_list.append(f"[{v.timestamp.strftime('%H:%M:%S')}] {v.event_type} ({v.severity}): {v.details}")

        score = min(100.0, score)

        # Base Category Map
        if score <= 15:
            category = "Low"
        elif score <= 45:
            category = "Medium"
        elif score <= 75:
            category = "High"
        else:
            category = "Critical"

        reasoning = f"Calculated rule-based risk score of {score:.1f} based on {len(violations)} anomalies."

        # 2. Refine assessment using Gemini if available
        if self.client and GENAI_AVAILABLE:
            try:
                prompt = f"""
                Analyze the following exam session anomalies to determine cheating risk:
                Session ID: {session_id}
                Student ID: {session.student_id}
                Exam Code: {session.exam_code}

                Recorded Anomalies:
                {chr(10).join(details_list)}

                Base calculated risk score is {score:.1f} ({category} Risk).
                Adjust this score based on patterns (e.g., rapid tab switches combined with head turned suggests copying answers).
                """

                response = self.client.models.generate_content(
                    model=self.model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=CheatingAssessment,
                        system_instruction=RISK_AGENT_INSTRUCTION
                    ),
                )
                
                # Parse output
                assessment_json = json.loads(response.text)
                score = float(assessment_json.get("risk_score", score))
                category = assessment_json.get("risk_category", category)
                reasoning = assessment_json.get("reasoning", reasoning)
                logger.info(f"Gemini evaluation finished. Risk Level: {category} ({score})")
            except Exception as e:
                logger.error(f"Gemini risk evaluation failed, falling back to base rules: {e}")

        verdict = RiskVerdict(
            risk_score=score,
            risk_category=category,
            reasoning=reasoning
        )

        db.add_risk_report(session_id, verdict)
        logger.info(f"Session {session_id} Risk Assessment: {category} ({score:.1f})")
        return verdict

# Singleton instance of Risk Assessment Agent Manager
risk_assessment_manager = RiskAssessmentAgentManager()
risk_assessment_agent = risk_assessment_manager.agent
