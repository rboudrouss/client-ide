import ctypes
from ctypes import CFUNCTYPE, POINTER, Array, BigEndianStructure, Structure, Union, addressof, byref, c_char, c_char_p, c_double, c_int, c_int8, c_int64, c_ubyte, c_uint16, c_uint32, c_void_p, cast, create_string_buffer, create_unicode_buffer, memmove, memset, pointer, py_object, pythonapi, sizeof, string_at, wstring_at
import numpy as np


class Point(Structure):
    _fields_ = [('kind', c_int8), ('x', c_double), ('counts', c_int * 3)]


class Header(BigEndianStructure):
    _pack_ = 1
    _layout_ = 'ms'
    _fields_ = [('length', c_uint16), ('address', c_uint32), ('flag', c_uint16)]


class Word(Union):
    _fields_ = [('whole', c_uint32), ('bytes', c_ubyte * 4)]


class Bits(Structure):
    _fields_ = [('low', c_uint32, 3), ('high', c_uint32, 5)]


point = Point(1, 2.5, (1, 2, 3))
print(sizeof(Point), Point.x.offset, bytes(point), list(point.counts))
print(bytes(Header(1, 0x01020304, 5)), Header.from_buffer_copy(b'\0\2\0\0\0\7\0\1').address)
print(list(Word(0x01020304).bytes), Bits(5, 9).high, sizeof(Bits))
text = create_string_buffer(b'hello', 10)
memmove(text, b'HE', 2)
print(text.value, string_at(text, 3), cast(text, c_void_p).value == addressof(text), cast(text, c_char_p).value)
memset(text, 0x61, 4)
print(text.raw, wstring_at(create_unicode_buffer('héé')))
number = c_int(4)
pointer(number).contents.value += 1
print(number.value, byref(number)._obj.value, POINTER(c_int)(number)[0], issubclass(c_char * 3, Array))
print(np.arange(3).ctypes.data_as(POINTER(c_int64))[2], np.ctypeslib.as_array((c_double * 2)(1, 2)).sum())
pythonapi.PyBytes_FromStringAndSize.restype = py_object
print(pythonapi.PyBytes_FromStringAndSize(b'abc', 2), pythonapi.Py_IsInitialized())
pythonapi.PyCapsule_New.restype = py_object
capsule = pythonapi.PyCapsule_New(c_void_p(addressof(number)), None, None)
pythonapi.PyCapsule_GetPointer.argtypes, pythonapi.PyCapsule_GetPointer.restype = (py_object, c_char_p), c_void_p
print(pythonapi.PyCapsule_GetPointer(capsule, None) == addressof(number))
for attempt in (lambda: c_int('a'), lambda: (c_int * 2)(1, 2, 3), lambda: ctypes.CDLL('/nowhere.so'), lambda: pythonapi.nothing):
    try:
        attempt()
    except Exception as error:
        print(type(error).__name__)
