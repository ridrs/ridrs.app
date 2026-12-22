// SPDX-License-Identifier: AGPL-3.0-or-later

//! Validate the representation and interval of a 206 before trusting any of its bytes.

use reqwest::header::{HeaderMap, CONTENT_LENGTH, CONTENT_RANGE};

/// A resume requests the entire tail. A player requests a bounded interval in a known file.
pub(crate) enum Request {
    Tail { start: u64, size: Option<u64> },
    Block { start: u64, end: u64, size: u64 },
}

fn number(value: &str) -> Option<u64> {
    if !value.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    value.parse().ok()
}

/// The total size, only if this response describes exactly the requested bytes.
/// A missing Content-Length (chunked transfer) still requires checking the actual body length.
pub(crate) fn checked_size(headers: &HeaderMap, request: Request) -> Option<u64> {
    let mut ranges = headers.get_all(CONTENT_RANGE).iter();
    let (unit, range) = ranges.next()?.to_str().ok()?.split_once(' ')?;
    if !unit.eq_ignore_ascii_case("bytes") || ranges.next().is_some() {
        return None;
    }
    let (span, total) = range.split_once('/')?;
    let (first, last) = span.split_once('-')?;
    let (start, end, size) = (number(first)?, number(last)?.checked_add(1)?, number(total)?);
    let (wanted_start, wanted_end, wanted_size) = match request {
        Request::Tail { start, size: known } => (start, size, known.unwrap_or(size)),
        Request::Block { start, end, size } => (start, end, size),
    };
    if start >= end || end > size || (start, end, size) != (wanted_start, wanted_end, wanted_size) {
        return None;
    }
    if let Some(length) = headers.get(CONTENT_LENGTH) {
        if number(length.to_str().ok()?)? != end - start {
            return None;
        }
    }
    Some(size)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_single_matching_interval_is_accepted() {
        let block = || Request::Block {
            start: 4,
            end: 8,
            size: 12,
        };
        let mut h = HeaderMap::new();
        assert_eq!(checked_size(&h, block()), None);
        for bad in [
            "bytes 0-3/12",
            "bytes 4-6/12",
            "bytes 4-7/13",
            "bytes 4-7/*",
            "bytes 4-7/7",
            "items 4-7/12",
            "bytes 4-18446744073709551615/12",
            "bytes +4-7/12",
        ] {
            h.insert(CONTENT_RANGE, bad.parse().unwrap());
            assert_eq!(checked_size(&h, block()), None, "{bad}");
        }
        h.insert(CONTENT_RANGE, "bytes 4-7/12".parse().unwrap());
        assert_eq!(checked_size(&h, block()), Some(12));
        assert_eq!(checked_size(&h, Request::Tail { start: 4, size: None }), None);
        h.insert(CONTENT_LENGTH, "5".parse().unwrap());
        assert_eq!(checked_size(&h, block()), None);
        h.insert(CONTENT_LENGTH, "4".parse().unwrap());
        assert_eq!(checked_size(&h, block()), Some(12));
        assert_eq!(checked_size(&h, Request::Tail { start: 4, size: Some(12) }), None);
        h.insert(CONTENT_RANGE, "bytes 4-7/8".parse().unwrap());
        assert_eq!(checked_size(&h, Request::Tail { start: 4, size: Some(12) }), None);
        assert_eq!(checked_size(&h, Request::Tail { start: 4, size: Some(8) }), Some(8));
        h.insert(CONTENT_RANGE, "bytes 4-7/12".parse().unwrap());
        h.append(CONTENT_RANGE, "bytes 4-7/12".parse().unwrap());
        assert_eq!(checked_size(&h, block()), None);
    }
}
