"""The page of the IDE does the TLS of the guest: what reaches it in clear on port 443 leaves as HTTPS."""

import _socket
import _weakref
import os

OPENSSL_VERSION_NUMBER = 0x30500090
OPENSSL_VERSION_INFO = (3, 5, 0, 9, 0)
OPENSSL_VERSION = 'OpenSSL 3.5.9 (TLS of the browser)'
_OPENSSL_API_VERSION = OPENSSL_VERSION_INFO
_DEFAULT_CIPHERS = 'DEFAULT'
_CIPHER = ('TLS_AES_256_GCM_SHA384', 'TLSv1.3', 256)

SSL_ERROR_SSL, SSL_ERROR_WANT_READ, SSL_ERROR_WANT_WRITE, SSL_ERROR_WANT_X509_LOOKUP = 1, 2, 3, 4
SSL_ERROR_SYSCALL, SSL_ERROR_ZERO_RETURN, SSL_ERROR_WANT_CONNECT, SSL_ERROR_EOF, SSL_ERROR_INVALID_ERROR_CODE = 5, 6, 7, 8, 10
CERT_NONE, CERT_OPTIONAL, CERT_REQUIRED = 0, 1, 2

VERIFY_DEFAULT = 0
VERIFY_CRL_CHECK_LEAF = 0x4
VERIFY_CRL_CHECK_CHAIN = 0xc
VERIFY_X509_STRICT = 0x20
VERIFY_ALLOW_PROXY_CERTS = 0x40
VERIFY_X509_TRUSTED_FIRST = 0x8000
VERIFY_X509_PARTIAL_CHAIN = 0x80000

ALERT_DESCRIPTION_CLOSE_NOTIFY = 0
ALERT_DESCRIPTION_UNEXPECTED_MESSAGE = 10
ALERT_DESCRIPTION_BAD_RECORD_MAC = 20
ALERT_DESCRIPTION_RECORD_OVERFLOW = 22
ALERT_DESCRIPTION_DECOMPRESSION_FAILURE = 30
ALERT_DESCRIPTION_HANDSHAKE_FAILURE = 40
ALERT_DESCRIPTION_BAD_CERTIFICATE = 42
ALERT_DESCRIPTION_UNSUPPORTED_CERTIFICATE = 43
ALERT_DESCRIPTION_CERTIFICATE_REVOKED = 44
ALERT_DESCRIPTION_CERTIFICATE_EXPIRED = 45
ALERT_DESCRIPTION_CERTIFICATE_UNKNOWN = 46
ALERT_DESCRIPTION_ILLEGAL_PARAMETER = 47
ALERT_DESCRIPTION_UNKNOWN_CA = 48
ALERT_DESCRIPTION_ACCESS_DENIED = 49
ALERT_DESCRIPTION_DECODE_ERROR = 50
ALERT_DESCRIPTION_DECRYPT_ERROR = 51
ALERT_DESCRIPTION_PROTOCOL_VERSION = 70
ALERT_DESCRIPTION_INSUFFICIENT_SECURITY = 71
ALERT_DESCRIPTION_INTERNAL_ERROR = 80
ALERT_DESCRIPTION_USER_CANCELLED = 90
ALERT_DESCRIPTION_NO_RENEGOTIATION = 100
ALERT_DESCRIPTION_UNSUPPORTED_EXTENSION = 110
ALERT_DESCRIPTION_CERTIFICATE_UNOBTAINABLE = 111
ALERT_DESCRIPTION_UNRECOGNIZED_NAME = 112
ALERT_DESCRIPTION_BAD_CERTIFICATE_STATUS_RESPONSE = 113
ALERT_DESCRIPTION_BAD_CERTIFICATE_HASH_VALUE = 114
ALERT_DESCRIPTION_UNKNOWN_PSK_IDENTITY = 115

PROTOCOL_SSLv23 = PROTOCOL_TLS = 2
PROTOCOL_TLS_CLIENT = 16
PROTOCOL_TLS_SERVER = 17
PROTOCOL_TLSv1 = 3
PROTOCOL_TLSv1_1 = 4
PROTOCOL_TLSv1_2 = 5

OP_ALL = 0x80000050
OP_NO_SSLv2 = 0
OP_NO_SSLv3 = 0x2000000
OP_NO_TLSv1 = 0x4000000
OP_NO_TLSv1_1 = 0x10000000
OP_NO_TLSv1_2 = 0x8000000
OP_NO_TLSv1_3 = 0x20000000
OP_CIPHER_SERVER_PREFERENCE = 0x400000
OP_SINGLE_DH_USE = OP_SINGLE_ECDH_USE = 0
OP_NO_TICKET = 0x4000
OP_LEGACY_SERVER_CONNECT = 0x4
OP_NO_COMPRESSION = 0x20000
OP_ENABLE_MIDDLEBOX_COMPAT = 0x100000
OP_NO_RENEGOTIATION = 0x40000000
OP_IGNORE_UNEXPECTED_EOF = 0x80
OP_ENABLE_KTLS = 0x8

HOSTFLAG_ALWAYS_CHECK_SUBJECT = 0x1
HOSTFLAG_NO_WILDCARDS = 0x2
HOSTFLAG_NO_PARTIAL_WILDCARDS = 0x4
HOSTFLAG_MULTI_LABEL_WILDCARDS = 0x8
HOSTFLAG_SINGLE_LABEL_SUBDOMAINS = 0x10
HOSTFLAG_NEVER_CHECK_SUBJECT = 0x20

ENCODING_PEM, ENCODING_DER = 1, 2
PROTO_MINIMUM_SUPPORTED, PROTO_MAXIMUM_SUPPORTED = -2, -1
PROTO_SSLv3, PROTO_TLSv1, PROTO_TLSv1_1, PROTO_TLSv1_2, PROTO_TLSv1_3 = 768, 769, 770, 771, 772

HAS_SNI = HAS_ECDH = HAS_ALPN = HAS_TLSv1_2 = HAS_TLSv1_3 = True
HAS_TLS_UNIQUE = HAS_NPN = HAS_SSLv2 = HAS_SSLv3 = HAS_TLSv1 = HAS_TLSv1_1 = HAS_PSK = HAS_PHA = False

_OBJECTS = [
    (129, 'serverAuth', 'TLS Web Server Authentication', '1.3.6.1.5.5.7.3.1'),
    (130, 'clientAuth', 'TLS Web Client Authentication', '1.3.6.1.5.5.7.3.2'),
]


class SSLError(OSError):
    library = reason = None

    def __str__(self):
        return self.strerror if isinstance(self.strerror, str) else str(self.args)


class SSLCertVerificationError(SSLError, ValueError):
    pass


class SSLZeroReturnError(SSLError):
    pass


class SSLWantReadError(SSLError):
    pass


class SSLWantWriteError(SSLError):
    pass


class SSLSyscallError(SSLError):
    pass


class SSLEOFError(SSLError):
    pass


def _unsupported(what):
    return SSLError(SSL_ERROR_SSL, f'{what}: the browser does the TLS of this Python, only for HTTPS requests on port 443; /usr/bin/python3 has its own')


def txt2obj(txt, name=False):
    for described in _OBJECTS:
        if txt == described[3] or name and txt in described:
            return described
    raise ValueError(f'unknown object {txt!r}')


def nid2obj(nid):
    for described in _OBJECTS:
        if nid == described[0]:
            return described
    raise ValueError(f'unknown NID {nid}')


def RAND_status():
    return True


def RAND_add(data, entropy):
    pass


RAND_bytes = os.urandom


def get_default_verify_paths():
    return 'SSL_CERT_FILE', '/etc/ssl/cert.pem', 'SSL_CERT_DIR', '/etc/ssl/certs'


class SSLSession:
    pass


class MemoryBIO:
    def __init__(self):
        self._content = bytearray()
        self._is_ended = False

    @property
    def pending(self):
        return len(self._content)

    @property
    def eof(self):
        return self._is_ended and not self._content

    def read(self, size=-1):
        if size < 0:
            size = len(self._content)
        data = bytes(self._content[:size])
        del self._content[:size]
        return data

    def write(self, data):
        if self._is_ended:
            raise SSLError(SSL_ERROR_SSL, 'cannot write() after write_eof()')
        self._content += data
        return len(data)

    def write_eof(self):
        self._is_ended = True


class _SocketTransport:
    def __init__(self, socket):
        self._socket = _weakref.ref(socket)

    @property
    def socket(self):
        socket = self._socket()
        if socket is None:
            raise SSLError(SSL_ERROR_SSL, 'Underlying socket connection gone')
        return socket

    def check(self):
        host, port = _socket.socket.getpeername(self.socket)[:2]
        if port != 443 or host == '::1' or host.startswith('127.'):
            raise _unsupported(f'{host} port {port}')

    def read_into(self, buffer, size):
        try:
            return _socket.socket.recv_into(self.socket, buffer, size)
        except BlockingIOError:
            raise SSLWantReadError(SSL_ERROR_WANT_READ, 'The operation did not complete (read)') from None

    def write(self, data):
        try:
            return _socket.socket.send(self.socket, data)
        except BlockingIOError:
            raise SSLWantWriteError(SSL_ERROR_WANT_WRITE, 'The operation did not complete (write)') from None


class _MemoryTransport:
    socket = None

    def __init__(self, incoming, outgoing):
        self._incoming = incoming
        self.write = outgoing.write

    def check(self):
        pass

    def read_into(self, buffer, size):
        data = self._incoming.read(size)
        if not data and size and not self._incoming.eof:
            raise SSLWantReadError(SSL_ERROR_WANT_READ, 'The operation did not complete (read)')
        memoryview(buffer).cast('B')[:len(data)] = data
        return len(data)


class _SSLSocket:
    session = None
    session_reused = False
    server_side = False

    def __init__(self, transport, context, server_hostname, owner):
        self._transport = transport
        self._owner = _weakref.ref(owner) if owner is not None else lambda: None
        self.context = context
        self.server_hostname = server_hostname

    @property
    def owner(self):
        return self._owner()

    def do_handshake(self):
        self._transport.check()

    def read(self, size=1024, buffer=None):
        if buffer is not None:
            length = memoryview(buffer).nbytes
            return self._transport.read_into(buffer, min(size, length) if size > 0 else length)
        if size < 0:
            raise ValueError('size should not be negative')
        content = bytearray(size)
        count = self._transport.read_into(content, size) if size else 0
        return bytes(memoryview(content)[:count])

    def write(self, data):
        return self._transport.write(data)

    def pending(self):
        return 0

    def shutdown(self):
        return self._transport.socket

    def getpeercert(self, binary_form=False):
        if binary_form:
            return None
        if self.context.verify_mode == CERT_NONE or not self.server_hostname:
            return {}
        return {'subject': ((('commonName', self.server_hostname),),), 'subjectAltName': (('DNS', self.server_hostname),)}

    def get_verified_chain(self):
        return None

    def get_unverified_chain(self):
        return None

    def get_channel_binding(self, cb_type='tls-unique'):
        return None

    def cipher(self):
        return _CIPHER

    def shared_ciphers(self):
        return None

    def version(self):
        return _CIPHER[1]

    def selected_alpn_protocol(self):
        return None

    def compression(self):
        return None

    def verify_client_post_handshake(self):
        raise _unsupported('client certificates')


def _setting(name):
    def write(self, value):
        self._settings[name] = value
    return property(lambda self: self._settings[name], write)


class _SSLContext:
    _DEFAULTS = {
        '_host_flags': HOSTFLAG_NO_PARTIAL_WILDCARDS,
        '_msg_callback': None,
        'check_hostname': False,
        'keylog_filename': None,
        'maximum_version': PROTO_MAXIMUM_SUPPORTED,
        'minimum_version': PROTO_TLSv1_2,
        'num_tickets': 2,
        'options': OP_ALL | OP_NO_SSLv3 | OP_CIPHER_SERVER_PREFERENCE | OP_NO_COMPRESSION | OP_ENABLE_MIDDLEBOX_COMPAT | OP_IGNORE_UNEXPECTED_EOF,
        'post_handshake_auth': False,
        'sni_callback': None,
        'verify_flags': VERIFY_X509_TRUSTED_FIRST,
        'verify_mode': CERT_NONE,
    }

    def __new__(cls, protocol=PROTOCOL_TLS, *args, **kwargs):
        if protocol not in (PROTOCOL_TLS, PROTOCOL_TLS_CLIENT, PROTOCOL_TLS_SERVER, PROTOCOL_TLSv1, PROTOCOL_TLSv1_1, PROTOCOL_TLSv1_2):
            raise ValueError('invalid or unsupported protocol version')
        self = super().__new__(cls)
        self._protocol = protocol
        self._settings = dict(_SSLContext._DEFAULTS)
        if protocol == PROTOCOL_TLS_CLIENT:
            self._settings.update(check_hostname=True, verify_mode=CERT_REQUIRED)
        return self

    _host_flags = _setting('_host_flags')
    _msg_callback = _setting('_msg_callback')
    keylog_filename = _setting('keylog_filename')
    maximum_version = _setting('maximum_version')
    minimum_version = _setting('minimum_version')
    num_tickets = _setting('num_tickets')
    options = _setting('options')
    post_handshake_auth = _setting('post_handshake_auth')
    sni_callback = _setting('sni_callback')
    verify_flags = _setting('verify_flags')
    security_level = 2

    @property
    def protocol(self):
        return self._protocol

    @property
    def check_hostname(self):
        return self._settings['check_hostname']

    @check_hostname.setter
    def check_hostname(self, value):
        self._settings['check_hostname'] = bool(value)
        if value and self._settings['verify_mode'] == CERT_NONE:
            self._settings['verify_mode'] = CERT_REQUIRED

    @property
    def verify_mode(self):
        return self._settings['verify_mode']

    @verify_mode.setter
    def verify_mode(self, value):
        if value not in (CERT_NONE, CERT_OPTIONAL, CERT_REQUIRED):
            raise ValueError('invalid value for verify_mode')
        if value == CERT_NONE and self._settings['check_hostname']:
            raise ValueError('Cannot set verify_mode to CERT_NONE when check_hostname is enabled.')
        self._settings['verify_mode'] = int(value)

    def _wrap_socket(self, sock, server_side, server_hostname=None, *, owner=None, session=None):
        return self._wrap(_SocketTransport(sock), server_side, server_hostname, owner)

    def _wrap_bio(self, incoming, outgoing, server_side, server_hostname=None, *, owner=None, session=None):
        return self._wrap(_MemoryTransport(incoming, outgoing), server_side, server_hostname, owner)

    def _wrap(self, transport, server_side, server_hostname, owner):
        if server_side:
            raise _unsupported('server')
        return _SSLSocket(transport, self, server_hostname, owner)

    def load_verify_locations(self, cafile=None, capath=None, cadata=None):
        if cafile is None and capath is None and cadata is None:
            raise TypeError('cafile, capath and cadata cannot be all omitted')
        for path in (cafile, capath):
            if path is not None:
                os.stat(path)

    def load_cert_chain(self, certfile, keyfile=None, password=None):
        raise _unsupported('own certificates')

    def load_dh_params(self, path):
        os.stat(path)

    def set_ciphers(self, ciphers):
        pass

    def _set_alpn_protocols(self, protocols):
        pass

    def set_default_verify_paths(self):
        pass

    def set_ecdh_curve(self, name):
        pass

    def session_stats(self):
        return dict.fromkeys(('number', 'connect', 'connect_good', 'connect_renegotiate', 'accept', 'accept_good', 'accept_renegotiate', 'hits', 'misses', 'timeouts', 'cache_full'), 0)

    def cert_store_stats(self):
        return {'x509': 0, 'crl': 0, 'x509_ca': 0}

    def get_ca_certs(self, binary_form=False):
        return []

    def get_ciphers(self):
        name, protocol, bits = _CIPHER
        return [{'name': name, 'protocol': protocol, 'strength_bits': bits, 'alg_bits': bits}]
