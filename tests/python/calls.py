import threading
from ctypes import CDLL, CFUNCTYPE, POINTER, Structure, c_char_p, c_double, c_float, c_int, c_long, c_longlong, c_size_t, c_void_p, create_string_buffer


class Division(Structure):
    _fields_ = [('quotient', c_int), ('remainder', c_int)]


class LongDivision(Structure):
    _fields_ = [('quotient', c_longlong), ('remainder', c_longlong)]


c = CDLL(None)
print(c.strlen(b'hello'), c.abs(-3), c.toupper(ord('a')), c.atoi(b'12'))
c.strtod.argtypes, c.strtod.restype = (c_char_p, c_void_p), c_double
c.pow.argtypes, c.pow.restype = (c_double, c_double), c_double
c.fabsf.argtypes, c.fabsf.restype = (c_float,), c_float
c.llabs.argtypes, c.llabs.restype = (c_longlong,), c_longlong
c.strstr.restype = c_char_p
print(c.strtod(b'2.5x', None), c.pow(2, 0.5), c.fabsf(-1.5), c.llabs(-2**40), c.strstr(b'one two', b'tw'))
text = create_string_buffer(64)
print(c.snprintf(text, 64, b'%d %s %.2f %lld %c', 3, b'a', c_double(1.5), c_longlong(2**40), 65), text.value)
c.div.restype, c.lldiv.argtypes, c.lldiv.restype = Division, (c_longlong, c_longlong), LongDivision
quotient, whole = c.div(17, 5), c.lldiv(2**41 + 1, 2)
print(quotient.quotient, quotient.remainder, whole.quotient, whole.remainder)

compared = CFUNCTYPE(c_int, POINTER(c_int), POINTER(c_int))
numbers = (c_int * 6)(5, 1, 4, 2, 3, 0)
c.qsort.argtypes, c.qsort.restype = (c_void_p, c_size_t, c_size_t, compared), None
c.qsort(numbers, 6, 4, compared(lambda a, b: a[0] - b[0]))
print(list(numbers))
scaled = CFUNCTYPE(c_double, c_double, c_longlong, c_float, c_char_p)(lambda a, b, c, d: a * b + c + len(d))
print(scaled(0.5, 2**33, 0.25, b'abc'))
halved = CFUNCTYPE(c_longlong, LongDivision)(lambda value: value.quotient // 2 + value.remainder)
print(halved(LongDivision(2**40, 1)))
sort = lambda: c.qsort(numbers, 6, 4, compared(lambda a, b: b[0] - a[0]))
threads = [threading.Thread(target=sort) for _ in range(3)]
for thread in threads:
    thread.start()
    thread.join()
print(list(numbers), scaled(1, 1, 1, b''))
closures = [compared(lambda a, b, i=i: i) for i in range(500)]
print(sum(closure(numbers, numbers) for closure in closures))
del closures
print(sum(CFUNCTYPE(c_long, c_long)(lambda a: a + 1)(i) for i in range(1000)))
