import os, signal, subprocess, sys, threading, time

print(subprocess.run("echo $NAME; exit 3", shell=True, env={"NAME": "value"}, capture_output=True))
print(subprocess.check_output([sys.executable, "-c", "import sys; print(sys.stdin.read()[::-1])"], input="abc", text=True))
first = subprocess.Popen(["echo", "one two"], stdout=subprocess.PIPE)
print(subprocess.check_output(["wc", "-w"], stdin=first.stdout, cwd="/", text=True).strip(), first.wait())
try:
    subprocess.run(["sleep", "10"], timeout=0.2)
except subprocess.TimeoutExpired as error:
    print(error)
try:
    subprocess.run(["no-such-program"])
except FileNotFoundError as error:
    print(error)

killed = subprocess.Popen(["sleep", "10"])
killed.terminate()
print(killed.wait(), os.waitstatus_to_exitcode(os.system("exit 4")))

signal.signal(signal.SIGUSR1, lambda number, frame: print("caught", signal.Signals(number).name))
threading.Timer(0.2, os.kill, (os.getpid(), signal.SIGUSR1)).start()
start = time.monotonic()
time.sleep(0.5)
print(time.monotonic() - start >= 0.5)

signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGUSR1})
os.kill(os.getpid(), signal.SIGUSR1)
print(signal.sigwait({signal.SIGUSR1}).name)

threading.Timer(0.2, os.kill, (os.getpid(), signal.SIGINT)).start()
try:
    threading.Event().wait(10)
except KeyboardInterrupt:
    print("interrupted")
sys.stdout.flush()
os.abort()
