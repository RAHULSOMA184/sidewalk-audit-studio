@echo off
cd /d "%~dp0"
python -m pip install -r requirements.txt
start "" http://localhost:8903
python server.py 8903
pause
