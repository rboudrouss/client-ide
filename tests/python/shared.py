from multiprocessing import Array, Barrier, Process, Value
import threading


def change(number, array):
    with number.get_lock():
        number.value += 3
    for i in range(len(array)):
        array[i] = -array[i]


if __name__ == "__main__":
    alone = Value("B")
    alone.value += 7
    barrier = Barrier(2)
    threading.Thread(target=barrier.wait).start()
    barrier.wait()
    number, array = Value("d", 0.5), Array("i", range(5))
    child = Process(target=change, args=(number, array))
    child.start()
    child.join()
    print(alone.value, number.value, array[:], child.exitcode)
