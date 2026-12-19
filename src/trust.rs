use crate::Result;
use tokio_rustls::rustls::{pki_types::CertificateDer, RootCertStore};

#[cfg(windows)]
pub fn roots() -> Result<RootCertStore> {
    use windows_sys::{core::w, Win32::Security::Cryptography::*};
    struct Handle(HCERTSTORE);
    impl Drop for Handle {
        fn drop(&mut self) {
            // SAFETY: exclusively owned store, enumeration has finished.
            unsafe { CertCloseStore(self.0, 0) };
        }
    }
    let mut roots = RootCertStore::empty();
    // SAFETY: valid system store identifier and terminated static name. Read-only.
    let store = unsafe {
        CertOpenStore(
            CERT_STORE_PROV_SYSTEM_W,
            0,
            0,
            CERT_STORE_OPEN_EXISTING_FLAG
                | CERT_STORE_READONLY_FLAG
                | CERT_SYSTEM_STORE_CURRENT_USER,
            w!("ROOT").cast(),
        )
    };
    if store.is_null() {
        return Err("tls");
    }
    let handle = Handle(store);
    let mut current = std::ptr::null();
    loop {
        // SAFETY: passing the previous pointer transfers ownership to Windows.
        current = unsafe { CertEnumCertificatesInStore(handle.0, current) };
        if current.is_null() {
            break;
        }
        // SAFETY: the certificate data remains live until the next enumeration.
        let data = unsafe { &*current };
        if !data.pbCertEncoded.is_null() && (1..=1024 * 1024).contains(&data.cbCertEncoded) {
            let der = unsafe {
                std::slice::from_raw_parts(data.pbCertEncoded, data.cbCertEncoded as usize)
            };
            let _ = roots.add(CertificateDer::from(der));
        }
    }
    if roots.is_empty() {
        Err("tls")
    } else {
        Ok(roots)
    }
}

#[cfg(not(windows))]
pub fn roots() -> Result<RootCertStore> {
    use tokio_rustls::rustls::pki_types::pem::PemObject;
    let mut roots = RootCertStore::empty();
    for system in [
        "/etc/ssl/certs/ca-certificates.crt",
        "/etc/pki/tls/certs/ca-bundle.crt",
        "/etc/ssl/cert.pem",
    ] {
        if let Ok(entries) = CertificateDer::pem_file_iter(system) {
            roots.add_parsable_certificates(entries.flatten());
            if !roots.is_empty() {
                return Ok(roots);
            }
        }
    }
    Err("tls")
}
