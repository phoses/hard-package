@echo off
setlocal
pushd "%~dp0" || exit /b 1

call npm.cmd run build
if errorlevel 1 goto failed
if not exist "share\" mkdir "share" || goto failed
copy /b /y "dist\Hard Package.html" "share\index.html" >nul || goto failed
fc /b "dist\Hard Package.html" "share\index.html" >nul || goto failed

echo Ready to share "%CD%\share\index.html"
popd
exit /b 0

:failed
echo Could not create a verified shareable file. See the error above.
popd
pause
exit /b 1
