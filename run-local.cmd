@echo off
rem UKUS AI: one-command local setup and run. See run-local.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-local.ps1" %*
