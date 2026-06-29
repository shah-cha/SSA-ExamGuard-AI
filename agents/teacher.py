import logging
import os
from typing import List, Dict, Any, Optional
from tools.db import db, Exam, Question

# Try to import Google ADK components
ADK_AVAILABLE = False
try:
    from google.adk.agents import Agent
    ADK_AVAILABLE = True
except ImportError:
    pass

logger = logging.getLogger("ExamGuardAI.TeacherAgent")

TEACHER_AGENT_INSTRUCTION = """
You are the Teacher Agent.
Your role is to author questions (single-choice, multi-choice, and marks assigned per item),
publish exam grades, and orchestrate analysis reporting using the Report Agent.
"""

class TeacherAgentManager:
    def __init__(self):
        self.agent = None
        if ADK_AVAILABLE:
            try:
                self.agent = Agent(
                    name="TeacherAgent",
                    model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
                    instruction=TEACHER_AGENT_INSTRUCTION
                )
                logger.info("Google ADK Teacher Agent created.")
            except Exception as e:
                logger.error(f"Failed to create Teacher Agent: {e}")

    def add_question(self, exam_code: str, question_text: str, options: List[str], correct_answers: List[str], single_answer: bool = True, marks: float = 1.0) -> Question:
        """
        Authors a question and appends it to the specified exam questionnaire.
        """
        exam = db.get_exam(exam_code)
        if not exam:
            raise ValueError(f"Exam code {exam_code} not found.")

        # Find next ID
        next_id = len(exam.questions) + 1
        
        question = Question(
            id=next_id,
            question_text=question_text,
            options=options,
            correct_answers=correct_answers,
            single_answer=single_answer,
            marks=marks
        )
        
        exam.questions.append(question)
        logger.info(f"Added question ID {next_id} to Exam {exam_code}. Marks: {marks}")
        return question

    def publish_results(self, exam_code: str) -> bool:
        """
        Marks an exam code as finished/inactive, sealing and publishing student grades.
        """
        exam = db.get_exam(exam_code)
        if not exam:
            raise ValueError(f"Exam code {exam_code} not found.")
            
        exam.is_active = False
        logger.info(f"Published results for Exam: {exam_code}. Exam is now closed to new entries.")
        return True

# Singleton instance of Teacher Agent Manager
teacher_agent_manager = TeacherAgentManager()
teacher_agent = teacher_agent_manager.agent
