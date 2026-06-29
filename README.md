# SSA ExamGuard AI 🛡️

**Track:** Agents for Good (Google AI Agents Capstone Project)

**SSA ExamGuard AI** is a smart virtual exam proctoring and integrity system built using the **Google Agent Development Kit (ADK)**, Google's **Gemini** models, and the **Model Context Protocol (MCP)**. 

The system leverages computer vision (**MediaPipe** and **OpenCV**) for real-time video telemetry analysis (e.g., eye gaze tracking, head pose estimation, facial presence) and correlates this data with system-level logs to monitor exam integrity. A reasoning agent analyzes the aggregated telemetry anomalies to provide high-fidelity, context-aware feedback instead of rigid, false-positive-prone rule checks.

---

## 📂 Project Structure

```text
SSA-ExamGuard-AI/
│
├── agents/             # Google ADK agent configurations and pipelines
│   └── __init__.py
│
├── skills/             # Custom agent skills and decision-making logic
│   └── __init__.py
│
├── tools/              # Custom tools (e.g., eye tracking, system logs, web-telemetry)
│   └── __init__.py
│
├── mcp/                # Model Context Protocol (MCP) server definitions and client interfaces
│   └── __init__.py
│
├── config/             # Configuration files (e.g., MCP configuration, model hyperparameters)
│   └── mcp_servers.json
│
├── tests/              # Automated unit and integration tests
│   └── __init__.py
│
├── .env.example        # Environment variables configuration template
├── main.py             # Entrypoint for the application (API and ADK initialization)
├── README.md           # Project documentation
└── requirements.txt    # Python dependencies
```

---

## 🛠️ Required Package Guide

Here are the specific packages utilized in this project:

1. **Google ADK (`google-adk`)**: Framework for multi-agent workflows, orchestration, and task delegation.
2. **Gemini (`google-genai`)**: The official, unified SDK to interact with Google's Gemini LLMs.
3. **MCP (`mcp` / `mcp[cli]`)**: Model Context Protocol SDK to standardise agent tools and data sources.
4. **FastAPI (`fastapi`, `uvicorn`)**: Modern web server to expose API endpoints for frontend/client telemetry.
5. **MediaPipe (`mediapipe`)**: Face Mesh and landmark pipelines for gaze and posture telemetry.
6. **OpenCV (`opencv-python`)**: Video capture, frame preprocessing, and helper tools.
7. **Pydantic (`pydantic`)**: Structured data validation and configurations.

---

## 🚀 Getting Started

### 1. Prerequisites
Ensure you have **Python 3.10+** installed on your system.

### 2. Set Up Virtual Environment
Create and activate a virtual environment:

```bash
# Windows (PowerShell)
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# macOS/Linux
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install Dependencies
```bash
pip install -r requirements.txt
```

### 4. Configuration
Copy the `.env.example` file to `.env`:
```bash
cp .env.example .env
```
Open `.env` and fill in your details (especially `GEMINI_API_KEY`).

### 5. Running the Application
To run the starter server/application:
```bash
python main.py
```
Or use the ADK CLI runner if using ADK workflows:
```bash
adk run agents/
```
