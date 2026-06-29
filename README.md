.
# 🎓 SSA ExamGuard AI

SSA ExamGuard AI is an AI-powered online examination and virtual proctoring system designed to ensure secure, fair, and intelligent remote assessments.

The system combines FastAPI, Google ADK Multi-Agent Architecture, Gemini AI, and MediaPipe to monitor students during online examinations, detect suspicious behavior, assess risk levels, and generate automated reports.

---

## Features

### 👨‍🏫 Teacher Portal
- Create online examinations
- Add multiple-choice and single-choice questions
- Generate unique exam codes
- Publish exams
- View exam analytics
- Download proctoring reports

### 👨‍🎓 Student Portal
- Join exams using exam codes
- Webcam-based AI monitoring
- Live exam timer
- Browser telemetry monitoring
- Automatic answer submission
- AI-based risk analysis

### 🤖 AI Proctoring
- Face detection using MediaPipe
- Student activity monitoring
- Browser focus detection
- Tab switching detection
- Risk assessment using AI agents
- Automated incident logging

### 📊 Reports
- Exam score
- Risk score
- Timeline of suspicious events
- AI-generated integrity report
- Downloadable PDF report

---

# System Architecture

```
Teacher Portal
       │
       ▼
FastAPI Backend
       │
 ┌───────────────┐
 │ Google ADK    │
 │ Multi-Agent   │
 └───────────────┘
       │
 ┌──────────────────────────────┐
 │ Proctor Agent                │
 │ Student Monitoring Agent     │
 │ Risk Assessment Agent        │
 │ Exam Management Agent        │
 │ Teacher Agent                │
 │ Report Agent                 │
 └──────────────────────────────┘
       │
       ▼
MediaPipe + Gemini AI
       │
       ▼
Reports & Analytics
```

---

# Tech Stack

## Backend
- Python
- FastAPI
- Uvicorn
- Pydantic

## AI
- Google ADK
- Gemini AI
- MediaPipe FaceMesh

## Frontend
- HTML5
- CSS3
- JavaScript

## Visualization
- Chart.js

---

# Project Structure

```
SSA-ExamGuard-AI/
│
├── agents/
├── frontend/
│   ├── css/
│   ├── js/
│   ├── index.html
│   ├── teacher.html
│   ├── student.html
│   └── report.html
│
├── tools/
├── config/
├── tests/
├── main.py
├── requirements.txt
└── README.md
```

---

# Installation

## Clone the repository

```bash
git clone https://github.com/YOUR_USERNAME/SSA-ExamGuard-AI.git
```

```
cd SSA-ExamGuard-AI
```

## Install dependencies

```bash
pip install -r requirements.txt
```

## Start Backend

```bash
python main.py
```

Backend runs at:

```
http://127.0.0.1:8000
```

Swagger API:

```
http://127.0.0.1:8000/docs
```

## Open Frontend

Open:

```
frontend/index.html
```

or serve it using any local web server.

---

# Future Improvements

- Voice monitoring
- Multiple face detection
- Cloud deployment
- Authentication system
- Database integration
- AI behavior prediction
- Mobile support

---

# Authors

Developed by **Shahi**

Bachelor of Science in Computer Science

---

# Acknowledgements

- Google ADK
- Google Gemini AI
- MediaPipe
- FastAPI
- Chart.js

