// SPDX-License-Identifier: AGPL-3.0-or-later

//! Flushing a file. On a Mac `File::sync_all` is `F_FULLFSYNC`, which has the drive empty its
//! cache; a network drive (SMB) answers that it cannot. There `fsync` is what is left: it sends
//! what was written to the server (ADR 0131).

use std::fs::File;
use std::io;

pub fn flush(file: &File) -> io::Result<()> {
    let full = file.sync_all();
    #[cfg(target_vendor = "apple")]
    let full = or_plain(full, || Ok(rustix::fs::fsync(file)?));
    full
}

/// `full`, or where the drive does not know that flush, `plain`. Any other failure stays one.
#[cfg(target_vendor = "apple")]
fn or_plain(full: io::Result<()>, plain: impl FnOnce() -> io::Result<()>) -> io::Result<()> {
    use rustix::io::Errno;
    let unknown = [Errno::NOTSUP, Errno::OPNOTSUPP, Errno::INVAL, Errno::NOTTY];
    match &full {
        Err(error) if unknown.iter().any(|errno| error.raw_os_error() == Some(errno.raw_os_error())) => plain(),
        _ => full,
    }
}

#[cfg(all(test, target_vendor = "apple"))]
mod tests {
    use super::*;

    #[test]
    fn a_network_drive_without_the_full_flush_gets_the_plain_one() {
        let unsupported = || Err(io::Error::from_raw_os_error(45));
        assert!(or_plain(unsupported(), || Ok(())).is_ok());
        let failed = or_plain(unsupported(), || Err(io::Error::from_raw_os_error(5)));
        assert_eq!(failed.unwrap_err().raw_os_error(), Some(5));
    }

    #[test]
    fn a_flush_that_failed_is_not_tried_another_way() {
        for errno in [5, 28] {
            let failed = or_plain(Err(io::Error::from_raw_os_error(errno)), || Ok(()));
            assert_eq!(failed.unwrap_err().raw_os_error(), Some(errno));
        }
    }
}
