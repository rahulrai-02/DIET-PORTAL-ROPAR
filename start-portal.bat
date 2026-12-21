@echo off
cd /d "%~dp0"
echo Starting Ropar District 103 Teachers Portal at http://localhost:8090 ...
start http://localhost:8090
python -m http.server 8090
