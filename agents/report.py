import logging
import os
import json
from typing import List, Dict, Any, Optional
from tools.db import db

# Try to import Google ADK components
ADK_AVAILABLE = False
try:
    from google.adk.agents import Agent
    ADK_AVAILABLE = True
except ImportError:
    pass

logger = logging.getLogger("ExamGuardAI.ReportAgent")

REPORT_AGENT_INSTRUCTION = """
You are the Report Agent.
Your job is to generate comprehensive integrity reports, statistical exam summaries,
and violation profiles in clean, structures formats (like JSON and Markdown tables).
"""

class ReportAgentManager:
    def __init__(self):
        self.agent = None
        if ADK_AVAILABLE:
            try:
                self.agent = Agent(
                    name="ReportAgent",
                    model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
                    instruction=REPORT_AGENT_INSTRUCTION
                )
                logger.info("Google ADK Report Agent created.")
            except Exception as e:
                logger.error(f"Failed to create Report Agent: {e}")

    def generate_session_report(self, session_id: str) -> Dict[str, Any]:
        """
        Gathers violations, answers, and latest risk score to return a single student audit packet.
        """
        session = db.get_session(session_id)
        if not session:
            return {"error": f"Session {session_id} not found."}

        violation_counts = {}
        for violation in session.violations:
            violation_counts[violation.event_type] = violation_counts.get(violation.event_type, 0) + 1

        latest_risk = db.get_latest_risk_report(session_id)
        
        report = {
            "session_id": session_id,
            "student_id": session.student_id,
            "exam_code": session.exam_code,
            "duration_sec": (session.end_time - session.start_time).total_seconds() if session.end_time else None,
            "status": session.status,
            "score_earned": session.score,
            "risk_summary": {
                "score": latest_risk.risk_score if latest_risk else 0.0,
                "category": latest_risk.risk_category if latest_risk else "Low",
                "reasoning": latest_risk.reasoning if latest_risk else "No assessment processed."
            },
            "violation_totals": violation_counts,
            "detailed_anomalies": [
                {
                    "timestamp": v.timestamp.isoformat(),
                    "event_type": v.event_type,
                    "severity": v.severity,
                    "details": v.details
                }
                for v in session.violations
            ]
        }
        
        logger.info(f"Generated student performance report for Session: {session_id}")
        return report

    def generate_exam_analytics(self, exam_code: str) -> Dict[str, Any]:
        """
        Generates overall statistics for a specific exam code across all students.
        """
        exam = db.get_exam(exam_code)
        if not exam:
            return {"error": f"Exam {exam_code} not found."}

        sessions = [s for s in db.list_sessions() if s.exam_code == exam_code]
        
        total_candidates = len(sessions)
        if total_candidates == 0:
            return {
                "exam_code": exam_code,
                "title": exam.title,
                "total_candidates": 0,
                "average_score": 0.0,
                "risk_distribution": {"Low": 0, "Medium": 0, "High": 0, "Critical": 0}
            }

        scores = [s.score for s in sessions if s.score is not None]
        avg_score = sum(scores) / len(scores) if scores else 0.0

        risk_dist = {"Low": 0, "Medium": 0, "High": 0, "Critical": 0}
        total_violations = 0

        for session in sessions:
            total_violations += len(session.violations)
            latest_risk = db.get_latest_risk_report(session.session_id)
            if latest_risk:
                category = latest_risk.risk_category
                risk_dist[category] = risk_dist.get(category, 0) + 1
            else:
                risk_dist["Low"] += 1

        analytics = {
            "exam_code": exam_code,
            "title": exam.title,
            "total_candidates": total_candidates,
            "average_score": avg_score,
            "risk_distribution": risk_dist,
            "total_integrity_anomalies": total_violations,
            "active_submissions": sum(1 for s in sessions if s.status == "submitted")
        }

        logger.info(f"Generated exam analytics for Exam Code: {exam_code}")
        return analytics

# Singleton instance of Report Agent Manager
report_agent_manager = ReportAgentManager()
report_agent = report_agent_manager.agent
