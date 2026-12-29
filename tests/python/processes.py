import asyncio, os, signal, subprocess, sys, threading, time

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

computing = subprocess.Popen([sys.executable, "-c", "print('computing', flush=True)\nwhile True: pass"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
print(computing.stdout.readline().strip())
computing.send_signal(signal.SIGINT)
print(computing.communicate()[1].splitlines()[-1], computing.returncode)

def too_long(number, frame):
    raise TimeoutError(signal.Signals(number).name)

signal.signal(signal.SIGALRM, too_long)
signal.setitimer(signal.ITIMER_REAL, 0.2, 5)
try:
    time.sleep(10)
except TimeoutError as error:
    print(error, 4 < signal.setitimer(signal.ITIMER_REAL, 0)[0] <= 5, signal.alarm(3), signal.alarm(0))

async def stopped():
    stop = asyncio.Event()
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, stop.set)
    threading.Timer(0.2, signal.pthread_kill, (threading.main_thread().ident, signal.SIGTERM)).start()
    await asyncio.wait_for(stop.wait(), 5)
    print("stopped")
asyncio.run(stopped())

threading.Timer(0.2, os.kill, (os.getpid(), signal.SIGINT)).start()
try:
    threading.Event().wait(10)
except KeyboardInterrupt:
    print("interrupted")
sys.stdout.flush()
os.abort()
