(
echo
echo "TRACE-RUNID-BEGIN"
uname -s
uname -r
uname -p
umask 077
cd /tmp || exit 2
/system/bin/hub-logger -s 4 -F1 -F2 -F3 -F4 -F7 -f /tmp/queue.kev > /tmp/logger.log 2>&1 &
logger=$!
sleep 1
kill -0 "$logger" || { cat /tmp/logger.log; exit 2; }
code=0
/system/bin/hub-probe RUNID > /tmp/probe.txt || code=$?
wait "$logger" || { cat /tmp/logger.log; exit 2; }
cat /tmp/logger.log
test "$code" = 0 || exit 2
echo "TRACE-RUNID-ROWS"
cat /tmp/probe.txt || exit 2
echo "TRACE-RUNID-KEV"
/system/bin/hub-encode /tmp/queue.kev || exit 2
echo "TRACE-RUNID-END"
) || echo "TRACE-RUNID-FAILED"
