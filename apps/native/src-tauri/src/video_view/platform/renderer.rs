// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;

/// SAFETY: Only AVSampleBufferVideoRenderer, whose queue and displayed pixel
/// buffer can be used across threads. The display layer stays in window_layers.
#[derive(Clone)]
struct Renderer(Retained<AnyObject>);
unsafe impl Send for Renderer {}
unsafe impl Sync for Renderer {}

/// What the timetable thread reads.
#[derive(Default)]
struct Schedule {
    timetable: Option<Timetable>,
    offset: ClockOffset,
    stop: bool,
}

pub struct Layer {
    layer: Lease,
    renderer: Renderer,
    /// The layer's control timebase: kept alive with the layer, set by the timetable thread.
    _timebase: Arc<Owned>,
    format: Owned,
    schedule: Arc<(Mutex<Schedule>, Condvar)>,
    thread: Option<JoinHandle<()>>,
    frame: Mutex<Option<Frame>>,
    placed: Arc<AtomicBool>,
}

/// Only the renderer and a lease leave this callback. The layer is never Send.
unsafe fn install_video(
    target: tauri::WebviewWindow,
    raw: *const AnyObject,
    clock: &Owned,
    slot: std::sync::Weak<Slot>,
) -> Result<(Lease, Renderer), String> {
    let main = objc2::MainThreadMarker::new().ok_or("Video requires the main thread")?;
    let view = unsafe { raw.as_ref() }.ok_or("Missing video web view")?;
    let _active = slot.upgrade().ok_or("Video open cancelled")?;
    let layer: Retained<AnyObject> = unsafe { msg_send![class!(AVSampleBufferDisplayLayer), new] };
    let renderer: Retained<AnyObject> = unsafe {
        let _: () = msg_send![&*layer, setVideoGravity: AVLayerVideoGravityResizeAspectFill];
        let _: () = msg_send![&*layer, setControlTimebase: clock.0.cast::<Timebase>()];
        let edr: Bool = msg_send![&*layer, respondsToSelector: objc2::sel!(setWantsExtendedDynamicRangeContent:)];
        if edr.as_bool() {
            let _: () = msg_send![&*layer, setWantsExtendedDynamicRangeContent: Bool::YES];
        }
        msg_send![&*layer, sampleBufferRenderer]
    };

    unsafe {
        let _: () = msg_send![&*layer, setHidden: true];
    }
    let lease = window_layers::install(main, target, view, Kind::Video, layer)?;
    Ok((lease, Renderer(renderer)))
}

impl Layer {
    pub fn open(
        window: &tauri::WebviewWindow,
        video: &OpenRequest,
        on_status: tauri::ipc::Channel<Status>,
        slot: std::sync::Weak<Slot>,
    ) -> Result<Self, String> {
        available()?;
        let format = format(video)?;
        let mut timebase: Ref = std::ptr::null();
        let status = unsafe {
            CMTimebaseCreateWithSourceClock(
                std::ptr::null(),
                CMClockGetHostTimeClock(),
                &mut timebase,
            )
        };
        if status != 0 || timebase.is_null() {
            return Err(format!("No timebase for the video layer ({status})"));
        }
        let timebase = Arc::new(Owned(timebase));
        unsafe {
            CMTimebaseSetTime(timebase.0, CMTime::seconds(0.0));
            CMTimebaseSetRate(timebase.0, 0.0);
        }

        let (tx, rx) = std::sync::mpsc::channel();
        let target = window.clone();
        let clock = timebase.clone();
        window
            .with_webview(move |webview| {
                // SAFETY: this WKWebView lives for the duration of the main-thread callback.
                let result = unsafe { install_video(target, webview.inner().cast(), &clock, slot) };
                let _ = tx.send(result);
            })
            .map_err(|error| error.to_string())?;
        let (layer, renderer) = rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| "No response from the video window")??;
        let schedule = Arc::new((Mutex::new(Schedule::default()), Condvar::new()));
        let frames = Arc::new(AtomicU64::new(0));
        let placed = Arc::new(AtomicBool::new(false));
        let thread = {
            let watched = Watched {
                renderer: renderer.clone(),
                frames: frames.clone(),
                placed: placed.clone(),
                on_status,
            };
            let (schedule, timebase) = (schedule.clone(), timebase.clone());
            std::thread::Builder::new()
                .name("video-view".into())
                .spawn(move || follow(&schedule, &timebase, &watched))
                .map_err(|error| error.to_string())?
        };
        Ok(Layer {
            layer,
            renderer,
            _timebase: timebase,
            format,
            schedule,
            thread: Some(thread),
            frame: Mutex::new(None),
            placed,
        })
    }

    pub fn enqueue(&self, samples: &[RawSample<'_>]) -> Result<(), String> {
        for sample in samples {
            let buffer = self.sample_buffer(sample)?;
            unsafe {
                let _: () = msg_send![&*self.renderer.0, enqueueSampleBuffer: buffer.0.cast::<SampleBuffer>()];
            }
        }
        Ok(())
    }

    fn sample_buffer(&self, sample: &RawSample<'_>) -> Result<Owned, String> {
        let length = sample.data.len();
        let mut block: Ref = std::ptr::null();
        let mut buffer: Ref = std::ptr::null();
        unsafe {
            let status = CMBlockBufferCreateWithMemoryBlock(
                std::ptr::null(),
                std::ptr::null_mut(),
                length,
                std::ptr::null(),
                std::ptr::null(),
                0,
                length,
                0,
                &mut block,
            );
            if status != 0 {
                return Err(format!("No block for a sample ({status})"));
            }
            let block = Owned(block);
            CMBlockBufferReplaceDataBytes(sample.data.as_ptr().cast(), block.0, 0, length);
            let timing = CMSampleTimingInfo {
                duration: CMTime::INVALID,
                presentation: CMTime::seconds(sample.time),
                decode: CMTime::INVALID,
            };
            let status = CMSampleBufferCreateReady(
                std::ptr::null(),
                block.0,
                self.format.0,
                1,
                1,
                &timing,
                1,
                &length,
                &mut buffer,
            );
            if status != 0 || buffer.is_null() {
                return Err(format!("No sample buffer ({status})"));
            }
            if !sample.key {
                let attachments = CMSampleBufferGetSampleAttachmentsArray(buffer, 1);
                if !attachments.is_null() {
                    CFDictionarySetValue(
                        CFArrayGetValueAtIndex(attachments, 0),
                        kCMSampleAttachmentKey_NotSync,
                        kCFBooleanTrue,
                    );
                }
            }
        }
        Ok(Owned(buffer))
    }

    pub fn timetable(&self, timetable: Timetable) {
        let frame = timetable.frame;
        {
            let (lock, wake) = &*self.schedule;
            let mut schedule = lock.lock().unwrap();
            schedule.offset.arrived(timetable.sent, host_ms());
            schedule.timetable = Some(timetable);
            wake.notify_one();
        }
        let mut placed = self.frame.lock().unwrap();
        if *placed != Some(frame) {
            *placed = Some(frame);
            drop(placed);
            self.place(frame);
        }
    }

    pub fn visible(&self) -> bool {
        self.placed.load(Ordering::Acquire)
    }
    fn place(&self, frame: Frame) {
        let placed = self.placed.clone();
        self.layer.layout(move |view, superview, layer| {
            let visible = frame.width > 0.0 && frame.height > 0.0;
            // The web view is flipped: its rect from the top left, converted to the superview's.
            let rect = NSRect::new(
                NSPoint::new(frame.x, frame.y),
                NSSize::new(frame.width, frame.height),
            );
            unsafe {
                let rect: NSRect = msg_send![view, convertRect: rect, toView: superview];
                let _: () = msg_send![layer, setFrame: rect];
                let _: () = msg_send![layer, setHidden: !visible];
            }
            placed.store(visible, Ordering::Release);
        });
    }
    pub fn flush(&self) {
        unsafe {
            let _: () = msg_send![&*self.renderer.0, flush];
        }
    }

    pub fn backdrop(&self) -> Backdrop {
        if !self.placed.load(Ordering::Relaxed) {
            return Backdrop::Black;
        }
        let Some(frame) = *self.frame.lock().unwrap() else {
            return Backdrop::Black;
        };
        let buffer = unsafe {
            let first: *const PixelBuffer = msg_send![&*self.renderer.0, copyDisplayedPixelBuffer];
            let mut raw: Ref = first.cast();
            if raw.is_null() {
                let (lock, _) = &*self.schedule;
                let _guard = lock.lock().unwrap();
                let rate = CMTimebaseGetRate(self._timebase.0);
                if rate != 0.0 {
                    let media = CMTimebaseGetTime(self._timebase.0);
                    CMTimebaseSetRate(self._timebase.0, 0.0);
                    let paused: *const PixelBuffer =
                        msg_send![&*self.renderer.0, copyDisplayedPixelBuffer];
                    raw = paused.cast();
                    CMTimebaseSetRateAndAnchorTime(
                        self._timebase.0,
                        rate,
                        media,
                        CMClockGetTime(CMClockGetHostTimeClock()),
                    );
                }
            }
            Owned(raw)
        };
        match pixel_buffer_to_srgb(buffer.0) {
            Some(image) => Backdrop::Video { frame, image },
            None => Backdrop::Black,
        }
    }
}
impl Drop for Layer {
    fn drop(&mut self) {
        {
            let (lock, wake) = &*self.schedule;
            lock.lock().unwrap().stop = true;
            wake.notify_one();
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        self.flush();
    }
}
/// The layer's status: failed when its renderer failed, shown once it showed a frame in place.
fn status_of(renderer: &Renderer, frames: u64, placed: bool) -> Status {
    let failed: isize = unsafe { msg_send![&*renderer.0, status] };
    // AVQueuedSampleBufferRenderingStatusFailed
    if failed == 2 {
        let error: Option<Retained<AnyObject>> = unsafe { msg_send![&*renderer.0, error] };
        let reason = error
            .map(|error| unsafe {
                let text: Retained<NSString> = msg_send![&*error, localizedDescription];
                text.to_string()
            })
            .unwrap_or_else(|| "The video layer failed".into());
        return Status::Failed { reason };
    }
    if frames > 0 && placed {
        Status::Shown { frames }
    } else {
        Status::Idle
    }
}

/// What the timetable thread watches and reports.
struct Watched {
    renderer: Renderer,
    frames: Arc<AtomicU64>,
    placed: Arc<AtomicBool>,
    on_status: tauri::ipc::Channel<Status>,
}

/// How often the thread looks which frame the layer shows, at most (ms).
const LOOK_MS: f64 = 4.0;
/// How often the thread reports the layer's status (ms).
const REPORT_MS: f64 = 500.0;

/// The timetable thread: sets the timebase when each segment begins, holds at the timetable's
/// end, and counts the frames the layer shows.
fn follow(schedule: &(Mutex<Schedule>, Condvar), timebase: &Owned, watched: &Watched) {
    let (lock, wake) = schedule;
    let mut applied: Option<Segment> = None;
    let mut shown = 0u64;
    let mut reported: Option<(f64, Status)> = None;
    let mut guard = lock.lock().unwrap();
    loop {
        if guard.stop {
            return;
        }
        let now = host_ms();
        let mut wait = LOOK_MS;
        if let (Some(timetable), Some(page_now)) = (
            &guard.timetable,
            guard.offset.host(0.0).map(|offset| now - offset),
        ) {
            if let Some((segment, _)) = segment_at(timetable, page_now) {
                if applied != Some(segment) {
                    applied = Some(segment);
                    let host = guard.offset.host(segment.from).unwrap_or(now);
                    unsafe {
                        CMTimebaseSetRateAndAnchorTime(
                            timebase.0,
                            segment.rate,
                            CMTime::seconds(segment.time),
                            CMClockMakeHostTimeFromSystemUnits(host_units(host)),
                        );
                    }
                }
                // Until the next segment begins, or the timetable ends.
                let next = timetable
                    .segments
                    .iter()
                    .map(|segment| segment.from)
                    .chain([timetable.to])
                    .find(|from| *from > page_now);
                if let Some(next) = next {
                    wait = wait.min(next - page_now).max(0.5);
                }
            }
        }
        let id = displayed(&watched.renderer);
        if id != 0 && id != shown {
            shown = id;
            watched.frames.fetch_add(1, Ordering::Relaxed);
        }
        if reported
            .as_ref()
            .map_or(true, |(at, _)| now - at >= REPORT_MS)
        {
            let status = status_of(
                &watched.renderer,
                watched.frames.load(Ordering::Relaxed),
                watched.placed.load(Ordering::Relaxed),
            );
            if reported.as_ref().map_or(true, |(_, last)| *last != status) {
                let _ = watched.on_status.send(status.clone());
            }
            reported = Some((now, status));
        }
        guard = wake
            .wait_timeout(guard, Duration::from_secs_f64(wait / 1000.0))
            .unwrap()
            .0;
    }
}

/// The frame the layer shows, as its IOSurface's id and seed; 0 for none.
fn displayed(renderer: &Renderer) -> u64 {
    unsafe {
        let buffer: *const PixelBuffer = msg_send![&*renderer.0, copyDisplayedPixelBuffer];
        let buffer: Ref = buffer.cast();
        if buffer.is_null() {
            return 0;
        }
        let surface = CVPixelBufferGetIOSurface(buffer);
        let id = if surface.is_null() {
            0
        } else {
            (u64::from(IOSurfaceGetID(surface)) << 32) | u64::from(IOSurfaceGetSeed(surface))
        };
        CFRelease(buffer);
        id
    }
}
