export const CERTIFICATE = '/usr/local/share/ca-certificates/client-ide.crt';
const BUNDLE = '/etc/ssl/certs/ca-certificates.crt';

export const TRUST = `
  mkdir -p ${CERTIFICATE.replace(/\/[^/]*$/, '')}
  cat > ${CERTIFICATE}
  [ -e ${BUNDLE}.image ] || cp ${BUNDLE} ${BUNDLE}.image
  cat ${BUNDLE}.image ${CERTIFICATE} > ${BUNDLE}
`;
