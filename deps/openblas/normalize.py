import pathlib
import re
import sys

SUBROUTINES = re.compile(r'(extern\s+|^)(/\* Subroutine \*/\s+)?int(\s+\w+_\s*\()', re.M)
XERBLA = re.compile(r'(xerbla_\(\s*char\s*\*\s*,\s*integer\s*\*\s*)\)')
MESSAGE = re.compile(r'^\s*fprintf\(std(?:out|err),\s*".*\);$', re.M)
CALL = re.compile(r'xerbla_\(\s*"(\w+)"\s*,\s*(&\w+)\s*\)')

root = pathlib.Path(sys.argv[1])
for directory in ('SRC', 'SRC/DEPRECATED', 'TESTING/MATGEN', 'INSTALL'):
    for path in (root / 'lapack-netlib' / directory).glob('*.c'):
        source = path.read_text()
        text = SUBROUTINES.sub(lambda match: f'{match[1]}{match[2] or ""}void{match[3]}', source)
        if re.search(r'^(/\* Subroutine \*/ )?void', text, re.M):
            text = text.replace('return 0;', 'return;')
        text = MESSAGE.sub(';', text)
        text = XERBLA.sub(r'\1, ftnlen)', text)
        text = CALL.sub(lambda call: f'xerbla_("{call[1]}", {call[2]}, (ftnlen){len(call[1])})', text)
        if text != source:
            path.write_text(text)

for path in (root / 'interface/lapack').glob('*.c'):
    source = path.read_text()
    head, name, body = source.partition('\nint NAME(')
    if name:
        path.write_text(f'{head}\nvoid NAME({body.replace("return 0;", "return;")}')

interface = root / 'common_interface.h'
routines = 'getrs|getrf|potrf|laswp|gesv|trtrs|lauum|laed3|getf2|potf2|lauu2|trti2|trtri|potri'
interface.write_text(re.sub(rf'^int(\s+BLASFUNC\((?:xerbla|[sdcz](?:{routines}))\))', r'void\1', interface.read_text(), flags=re.M))
xerbla = root / 'driver/others/xerbla.c'
xerbla.write_text(re.sub(r'\bint( (?:BLASFUNC\(xerbla\)|__xerbla|openblas_xerbla_dispatch))', r'void\1', xerbla.read_text()).replace('name_length);\n  return 0;', 'name_length);'))

sources = root / 'lapack-netlib/SRC'
transtype = sources / 'chla_transtype.c'
transtype.write_text(transtype.read_text().replace('VOID chla_transtype_(char *ret_val, integer ret_val_len, \n\tinteger *trans)\n{', 'char chla_transtype_(integer *trans)\n{\n    char ret_val[1];').replace('return ;', 'return *ret_val;'))
array = sources / 'xerbla_array.c'
array.write_text(array.read_text().replace(', integer srname_array_len)', ')'))
