import multiprocessing as mp
import os
import queue
import time
from concurrent.futures import ProcessPoolExecutor


def square(x):
    return x * x


def consume(tasks, results, lock, total):
    while (task := tasks.get()) is not None:
        with lock:
            total.append(task)
        results.put((task, os.getpid()))


def hold(lock, taken, release):
    with lock:
        taken.set()
        release.wait()


def fail():
    raise KeyError("in the child")


if __name__ == "__main__":
    print("parent", flush=True)
    with ProcessPoolExecutor(2) as pool:
        print(list(pool.map(square, range(6))))
        try:
            pool.submit(fail).result()
        except KeyError as error:
            print(error)
    with mp.Pool(2) as pool:
        print(pool.map(square, range(5)), pool.apply_async(square, (9,)).get(), sorted(pool.imap_unordered(square, range(4))))

    with mp.Manager() as manager:
        tasks, results, lock, total = mp.Queue(), mp.Queue(), mp.Lock(), manager.list()
        workers = [mp.Process(target=consume, args=(tasks, results, lock, total)) for _ in range(2)]
        for worker in workers:
            worker.start()
        for task in [*range(200), None, None]:
            tasks.put(task)
        done = [results.get() for _ in range(200)]
        for worker in workers:
            worker.join()
        print(sorted(task for task, _ in done) == sorted(total) == list(range(200)), [worker.exitcode for worker in workers])
        time.sleep(0.1)
        print(tasks.qsize(), tasks.empty(), results.qsize())

    lock, taken, release = mp.Lock(), mp.Event(), mp.Event()
    holder = mp.Process(target=hold, args=(lock, taken, release))
    holder.start()
    taken.wait()
    start = time.monotonic()
    print(lock.acquire(timeout=0.2), 0.2 <= time.monotonic() - start < 1, lock.acquire(block=False))
    release.set()
    print(lock.acquire(), holder.join(), holder.exitcode)
    lock.release()

    again = mp.RLock()
    print(again.acquire(), again.acquire(), again.release(), again.release())
    for misuse in again.release, lock.release, mp.BoundedSemaphore(2).release:
        try:
            misuse()
        except (AssertionError, ValueError) as error:
            print(type(error).__name__, error)
    small = mp.Queue(1)
    small.put(1)
    try:
        small.put(2, timeout=0.05)
    except queue.Full:
        print("full", small.get(), mp.Semaphore(3).get_value())
    sleeper = mp.Process(target=time.sleep, args=(60,))
    sleeper.start()
    sleeper.terminate()
    sleeper.join()
    print(sleeper.exitcode)
    receiver, sender = mp.Pipe(duplex=False)
    sender.send({"a": [1, 2]})
    print(receiver.recv(), receiver.poll(0))
