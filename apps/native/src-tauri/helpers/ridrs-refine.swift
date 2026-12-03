// SPDX-License-Identifier: AGPL-3.0-or-later
//
// ridrs-refine (ADR 0110): computes one refined stretch of a route's video with Apple's frame rate
// conversion (VTFrameProcessor, macOS 15.4+).
//
//   ridrs-refine --video <path> --from <s> --to <s> --factor <n> --out <path>
//   ridrs-refine --video <path> --unchanged-since <revision>
//
// It decodes the video from its first frame at or after `from` to `to` (AVAssetReader), writes
// each frame and `factor - 1` frames between it and the next (VTFrameRateConversion) as H.264 to
// `out` (AVAssetWriter, MP4), its first frame a keyframe at time 0. It prints progress lines
// `{"progress":0.42}` and, at the end, `{"from":…,"to":…,"frames":…}`: the times of its first
// frame and of the frame after its last, s of the video. All times are the container's, as the
// frame player reads them, also where AVFoundation's differ (a fragmented MP4). It exits with 0,
// or with 1 and the reason on stderr. Cancelled, it is ended by a signal and leaves `out`
// half-written.
//
// With `--unchanged-since` it prints `{"unchanged":true}` where the stretches of the video that
// the program's revision `revision` computed would come out the same now, else `false`.

import AVFoundation
import CoreMedia
import CoreVideo
import Foundation
import VideoToolbox

/// Ends with the reason on one line: the app shows the last line as the reason.
func fail(_ message: String) -> Never {
    let line = message.split(whereSeparator: \.isNewline).joined(separator: " ")
    FileHandle.standardError.write((line + "\n").data(using: .utf8)!)
    exit(1)
}

func say(_ json: String) {
    FileHandle.standardOutput.write((json + "\n").data(using: .utf8)!)
}

/// The revision of the stretches it computes (ADR 0110), as `video-interpolate-tauri` says it:
/// 1 until 2026-12-03, 2 since the times of a fragmented MP4 follow its `tfdt`.
let revision = 2

// MARK: arguments

var options: [String: String] = [:]
var arguments = CommandLine.arguments.dropFirst().makeIterator()
while let name = arguments.next() {
    guard name.hasPrefix("--"), let value = arguments.next() else { fail("usage: ridrs-refine --video <path> --from <s> --to <s> --factor <n> --out <path>") }
    options[String(name.dropFirst(2))] = value
}
if let since = options["unchanged-since"].flatMap(Int.init), let videoPath = options["video"] {
    say("{\"unchanged\":\(unchanged(videoPath: videoPath, since: since))}")
    exit(0)
}
guard let videoPath = options["video"], let outPath = options["out"],
      let from = options["from"].flatMap(Double.init), let to = options["to"].flatMap(Double.init),
      let factor = options["factor"].flatMap(Int.init), to > from, factor >= 2
else { fail("usage: ridrs-refine --video <path> --from <s> --to <s> --factor <n> --out <path>") }

/// Why this device cannot: the app tells the rider so, and refines nothing (ADR 0110).
let unsupported = "This device cannot compute in-between frames: frame rate conversion needs macOS 15.4 on Apple silicon"

if #available(macOS 15.4, *) {
    // VP9 (YouTube's HLS formats, VP9 in MP4): its decoder ships with macOS but is loaded only on request.
    VTRegisterSupplementalVideoDecoderIfAvailable(kCMVideoCodecType_VP9)
    run()
} else {
    fail(unsupported)
}

// MARK: the timeline of a fragmented MP4

/// Where a fragment of a fragmented MP4 (YouTube's DASH formats) begins, s from the track's first
/// sample: on AVFoundation's timeline and on the container's.
struct Fragment {
    let reader: Double
    let container: Double
}

/// A fragment's samples lie on the container's timeline from its `tfdt` on, which the frame player
/// (mediabunny) and ffmpeg follow. AVFoundation instead adds up the sample durations of the
/// fragments before it, which YouTube's VP9 makes 1 ms shorter than the 6.006 s from one `tfdt` to
/// the next: 0.1 s off after 10 minutes. The fragments of the track (by default the first video
/// track) to past `until` (container s),
/// or to the first whose two times differ where `toDifference`, read from the boxes' headers and
/// the `moof` boxes alone; none for an MP4 that is not fragmented.
func fragments(path: String, track wanted: CMPersistentTrackID? = nil, until: Double, toDifference: Bool = false) -> [Fragment] {
    guard let file = FileHandle(forReadingAtPath: path) else { return [] }
    defer { try? file.close() }
    func read(_ offset: UInt64, _ length: Int) -> Data {
        guard (try? file.seek(toOffset: offset)) != nil else { return Data() }
        return (try? file.read(upToCount: length)) ?? Data()
    }
    func u32(_ data: Data, _ at: Int) -> UInt64 {
        data.count >= at + 4 ? data[data.startIndex + at ..< data.startIndex + at + 4].reduce(0) { $0 << 8 | UInt64($1) } : 0
    }
    func u64(_ data: Data, _ at: Int) -> UInt64 { u32(data, at) << 32 | u32(data, at + 4) }
    /// The boxes in `data`: type, payload.
    func boxes(_ data: Data) -> [(type: String, payload: Data)] {
        var found: [(String, Data)] = []
        var at = 0
        while at + 8 <= data.count {
            var size = Int(u32(data, at)), header = 8
            if size == 1 { size = Int(u64(data, at + 8)); header = 16 } else if size == 0 { size = data.count - at }
            guard size >= header, at + size <= data.count else { break }
            let type = String(decoding: data[data.startIndex + at + 4 ..< data.startIndex + at + 8], as: UTF8.self)
            found.append((type, data.subdata(in: data.startIndex + at + header ..< data.startIndex + at + size)))
            at += size
        }
        return found
    }
    func child(_ data: Data, _ path: [String]) -> Data? {
        path.reduce(Optional(data)) { data, type in data.flatMap { boxes($0).first { $0.type == type }?.payload } }
    }

    var track: UInt64 = wanted.map { UInt64($0) } ?? 0
    var timescale: UInt64 = 0
    var trexDuration: UInt64 = 0
    var found: [Fragment] = []
    var firstTime: UInt64?
    var summed: UInt64 = 0
    var offset: UInt64 = 0
    while true {
        let header = read(offset, 16)
        guard header.count >= 8 else { break }
        var size = u32(header, 0)
        if size == 1 { size = u64(header, 8) }
        let type = String(decoding: header[header.startIndex + 4 ..< header.startIndex + 8], as: UTF8.self)
        guard size >= 8 else { break }
        if type == "moov" {
            let moov = read(offset + 8, Int(size - 8))
            for trak in boxes(moov).filter({ $0.type == "trak" }) {
                guard let tkhd = child(trak.payload, ["tkhd"]), let mdhd = child(trak.payload, ["mdia", "mdhd"]),
                      let hdlr = child(trak.payload, ["mdia", "hdlr"]) else { continue }
                let id = u32(tkhd, tkhd.first == 1 ? 20 : 12)
                let video = hdlr.count >= 12 && String(decoding: hdlr[hdlr.startIndex + 8 ..< hdlr.startIndex + 12], as: UTF8.self) == "vide"
                guard wanted == nil ? video && timescale == 0 : id == track else { continue }
                track = id
                timescale = u32(mdhd, mdhd.first == 1 ? 20 : 12)
            }
            for trex in boxes(child(moov, ["mvex"]) ?? Data()).filter({ $0.type == "trex" }) where u32(trex.payload, 4) == track {
                trexDuration = u32(trex.payload, 12)
            }
        } else if type == "moof", timescale > 0 {
            for traf in boxes(read(offset + 8, Int(size - 8))).filter({ $0.type == "traf" }) {
                guard let tfhd = child(traf.payload, ["tfhd"]), u32(tfhd, 4) == track,
                      let tfdt = child(traf.payload, ["tfdt"]) else { continue }
                let time = tfdt.first == 1 ? u64(tfdt, 4) : u32(tfdt, 4)
                // tfhd: base data offset (0x1), sample description index (0x2), default duration (0x8).
                let flags = u32(tfhd, 0) & 0xFFFFFF
                let defaultAt = 8 + (flags & 0x1 != 0 ? 8 : 0) + (flags & 0x2 != 0 ? 4 : 0)
                let defaultDuration = flags & 0x8 != 0 ? u32(tfhd, Int(defaultAt)) : trexDuration
                let first = firstTime ?? time
                firstTime = first
                found.append(Fragment(reader: Double(summed) / Double(timescale), container: Double(time - min(time, first)) / Double(timescale)))
                for trun in boxes(traf.payload).filter({ $0.type == "trun" }) {
                    // trun: data offset (0x1), first sample flags (0x4); per sample duration (0x100),
                    // size (0x200), flags (0x400), composition time offset (0x800).
                    let flags = u32(trun.payload, 0) & 0xFFFFFF
                    let count = u32(trun.payload, 4)
                    guard flags & 0x100 != 0 else { summed += count * defaultDuration; continue }
                    var at = 8 + (flags & 0x1 != 0 ? 4 : 0) + (flags & 0x4 != 0 ? 4 : 0)
                    let stride = [0x100, 0x200, 0x400, 0x800].filter { flags & UInt64($0) != 0 }.count * 4
                    for _ in 0 ..< count {
                        summed += u32(trun.payload, at)
                        at += stride
                    }
                }
                if let last = found.last, last.container > until || (toDifference && differs(last)) { return found }
            }
        }
        offset += size
    }
    return found
}

/// Whether a fragment begins at different times on the two timelines, by half a millisecond or more.
func differs(_ fragment: Fragment) -> Bool { abs(fragment.container - fragment.reader) >= 0.0005 }

/// Whether the stretches of a video that revision `since` computed would come out the same now:
/// those of revision 1 differ where the video's timelines differ, by a fragment's `tfdt`.
/// The boxes alone: AVFoundation would walk every fragment of the file before it named a track.
func unchanged(videoPath: String, since: Int) -> Bool {
    guard since < revision else { return true }
    guard FileManager.default.isReadableFile(atPath: videoPath) else { fail("The video cannot be read") }
    return !fragments(path: videoPath, until: .infinity, toDifference: true).contains(where: differs)
}

/// The fragment that holds `time` on one of the two timelines.
func fragment(_ fragments: [Fragment], at time: Double, on timeline: KeyPath<Fragment, Double>) -> Fragment? {
    fragments.last { $0[keyPath: timeline] <= time + 1e-6 } ?? fragments.first
}

@available(macOS 15.4, *)
func run() {
    guard VTFrameRateConversionConfiguration.isSupported else { fail(unsupported) }

    // MARK: the video

    let asset = AVURLAsset(url: URL(fileURLWithPath: videoPath))
    let semaphore = DispatchSemaphore(value: 0)
    var loadedTrack: AVAssetTrack?
    var loadError: Error?
    Task {
        do { loadedTrack = try await asset.loadTracks(withMediaType: .video).first } catch { loadError = error }
        semaphore.signal()
    }
    semaphore.wait()
    guard let track = loadedTrack else { fail("The video cannot be read: \(loadError?.localizedDescription ?? "it has no video track")") }

    var size = CGSize.zero
    var dataRate: Float = 0
    Task {
        size = (try? await track.load(.naturalSize)) ?? .zero
        dataRate = (try? await track.load(.estimatedDataRate)) ?? 0
        semaphore.signal()
    }
    semaphore.wait()
    let width = Int(size.width), height = Int(size.height)
    guard width > 0, height > 0 else { fail("The video has no size") }

    guard let configuration = VTFrameRateConversionConfiguration(
        frameWidth: width, frameHeight: height, usePrecomputedFlow: false,
        qualityPrioritization: .normal, revision: VTFrameRateConversionConfiguration.defaultRevision)
    else { fail("Frame rate conversion cannot take a video of \(width) × \(height)") }
    let processor = VTFrameProcessor()
    do { try processor.startSession(configuration: configuration) } catch { fail("Frame rate conversion did not start: \(error)") }

    // `from`, `to` and the stretch's times are the container's (the frame player's); AVFoundation's
    // differ for a fragmented MP4: the samples' times are mapped both ways.
    let base = (track.canProvideSampleCursors ? track.makeSampleCursorAtFirstSampleInDecodeOrder()?.decodeTimeStamp.seconds : nil) ?? 0
    let timeline = fragments(path: videoPath, track: track.trackID, until: to + 1)
    /// Container s minus AVFoundation's s, for a sample at `time` s on one of the two timelines.
    func shift(at time: Double, on side: KeyPath<Fragment, Double>) -> Double {
        fragment(timeline, at: time - base, on: side).map { $0.container - $0.reader } ?? 0
    }
    func readerTime(_ time: Double) -> Double { time - shift(at: time, on: \.container) }

    // The samples are read from the keyframe at or before `from`, which the decoder needs first,
    // and a little beyond `to`, for the frame after the stretch's last.
    var readFrom = max(0, readerTime(from) - 10)
    if track.canProvideSampleCursors,
       let cursor = track.makeSampleCursor(presentationTimeStamp: CMTime(seconds: readerTime(from), preferredTimescale: 90_000)) {
        var steps = 0
        while !cursor.currentSampleSyncInfo.sampleIsFullSync.boolValue, steps < 10_000, cursor.stepInDecodeOrder(byCount: -1) == -1 {
            steps += 1
        }
        if cursor.currentSampleSyncInfo.sampleIsFullSync.boolValue { readFrom = min(readerTime(from), cursor.presentationTimeStamp.seconds) }
    }
    let reader: AVAssetReader
    do { reader = try AVAssetReader(asset: asset) } catch { fail("The video cannot be read: \(error)") }
    reader.timeRange = CMTimeRange(
        start: CMTime(seconds: readFrom, preferredTimescale: 90_000),
        end: CMTime(seconds: readerTime(to) + 1, preferredTimescale: 90_000))
    // The samples as they are stored: decoded below by a session of our own, which leaves out a
    // frame it cannot decode where AVAssetReader's own decoding would stop the whole read (the
    // 3-byte "show existing frame" units of libaom's AV1 do that).
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
    output.alwaysCopiesSampleData = false
    reader.add(output)
    guard reader.startReading() else { fail("The video cannot be read: \(reader.error.map { "\($0)" } ?? "unknown")") }

    // MARK: the stretch's file

    try? FileManager.default.removeItem(atPath: outPath)
    let writer: AVAssetWriter
    do { writer = try AVAssetWriter(outputURL: URL(fileURLWithPath: outPath), fileType: .mp4) } catch { fail("The stretch cannot be written: \(error)") }
    // As many bits per frame as the video has, at least 2 Mbit/s for the 30 frames of a second.
    let sourceRate = Double(dataRate > 0 ? dataRate : 8_000_000)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: width,
        AVVideoHeightKey: height,
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: Int(max(2_000_000, sourceRate * Double(factor) * 0.75)),
            AVVideoAllowFrameReorderingKey: false,
            AVVideoMaxKeyFrameIntervalDurationKey: 2.0,
            AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        ] as [String: Any],
    ])
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
        kCVPixelBufferWidthKey as String: width,
        kCVPixelBufferHeightKey as String: height,
        kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
    ])
    writer.add(input)
    guard writer.startWriting() else { fail("The stretch cannot be written: \(writer.error.map { "\($0)" } ?? "unknown")") }
    writer.startSession(atSourceTime: .zero)

    // MARK: pixel formats: the processor takes half-float RGBA, the codecs 4:2:0

    var transfer: VTPixelTransferSession?
    VTPixelTransferSessionCreate(allocator: nil, pixelTransferSessionOut: &transfer)
    guard let transfer else { fail("No pixel transfer session") }

    func buffer(_ attributes: [String: Any], format: OSType) -> CVPixelBuffer {
        var attrs = attributes
        attrs[kCVPixelBufferPixelFormatTypeKey as String] = format
        attrs[kCVPixelBufferWidthKey as String] = width
        attrs[kCVPixelBufferHeightKey as String] = height
        attrs[kCVPixelBufferIOSurfacePropertiesKey as String] = [:] as [String: Any]
        var made: CVPixelBuffer?
        let status = CVPixelBufferCreate(nil, width, height, format, attrs as CFDictionary, &made)
        guard status == kCVReturnSuccess, let made else { fail("No pixel buffer (\(status))") }
        return made
    }

    let half = kCVPixelFormatType_64RGBAHalf
    func toHalf(_ source: CVPixelBuffer) -> CVPixelBuffer {
        let target = buffer(configuration.sourcePixelBufferAttributes, format: half)
        let status = VTPixelTransferSessionTransferImage(transfer, from: source, to: target)
        guard status == noErr else { fail("Pixel transfer failed (\(status))") }
        return target
    }
    func toCodec(_ source: CVPixelBuffer) -> CVPixelBuffer {
        let target = buffer([:], format: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)
        let status = VTPixelTransferSessionTransferImage(transfer, from: source, to: target)
        guard status == noErr else { fail("Pixel transfer failed (\(status))") }
        return target
    }

    func append(_ pixels: CVPixelBuffer, at seconds: Double) {
        while !input.isReadyForMoreMediaData { usleep(1000) }
        let time = CMTime(seconds: seconds, preferredTimescale: 90_000)
        guard adaptor.append(pixels, withPresentationTime: time) else {
            fail("The stretch cannot be written: \(writer.error.map { "\($0)" } ?? "unknown")")
        }
    }

    // MARK: decoding

    var decoder: VTDecompressionSession?
    var decoderFormat: CMFormatDescription?
    /// Decoded frames not yet taken, in the order they came; taken in the order of their time.
    var decoded: [(time: Double, pixels: CVPixelBuffer)] = []
    var undecodable = 0
    /// Frames held back before the earliest is taken: enough for B-frames to come in.
    let reorder = 8

    func decode(_ sample: CMSampleBuffer) {
        guard let format = CMSampleBufferGetFormatDescription(sample), CMSampleBufferGetNumSamples(sample) > 0 else { return }
        if let session = decoder, let known = decoderFormat, !CMFormatDescriptionEqual(known, otherFormatDescription: format),
           !VTDecompressionSessionCanAcceptFormatDescription(session, formatDescription: format) {
            VTDecompressionSessionWaitForAsynchronousFrames(session)
            VTDecompressionSessionInvalidate(session)
            decoder = nil
        }
        if decoder == nil {
            var made: VTDecompressionSession?
            let attributes: [String: Any] = [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
            ]
            let status = VTDecompressionSessionCreate(
                allocator: nil, formatDescription: format, decoderSpecification: nil,
                imageBufferAttributes: attributes as CFDictionary, outputCallback: nil, decompressionSessionOut: &made)
            guard status == noErr, let made else { fail("This Mac cannot decode the video (\(status))") }
            decoder = made
            decoderFormat = format
        }
        // The sample's fragment by its decode time, which never lies before the fragment's start.
        let decodeTime = CMSampleBufferGetDecodeTimeStamp(sample)
        let timeShift = shift(at: (decodeTime.isValid ? decodeTime : CMSampleBufferGetPresentationTimeStamp(sample)).seconds, on: \.reader)
        var info = VTDecodeInfoFlags()
        let status = VTDecompressionSessionDecodeFrame(decoder!, sampleBuffer: sample, flags: [], infoFlagsOut: &info) { status, _, image, time, _ in
            if status == noErr, let image, time.isValid {
                decoded.append((time: time.seconds + timeShift, pixels: image))
            } else if status != noErr {
                undecodable += 1
            }
        }
        if status != noErr { undecodable += 1 }
    }

    /// The decoded frame with the earliest time, once enough are held back, or at the end any.
    func nextFrame(atEnd: Bool) -> (time: Double, pixels: CVPixelBuffer)? {
        guard decoded.count > (atEnd ? 0 : reorder) else { return nil }
        let earliest = decoded.indices.min { decoded[$0].time < decoded[$1].time }!
        return decoded.remove(at: earliest)
    }

    // MARK: the frames

    let destinations = (1..<factor).map { _ in buffer(configuration.destinationPixelBufferAttributes, format: half) }
    let phases = (1..<factor).map { Float($0) / Float(factor) }
    var previous: (time: Double, pixels: CVPixelBuffer, half: CVPixelBuffer)?
    var first: Double?
    var after: Double?
    var frames = 0
    var shownProgress = -1

    var ended = false
    var lastTaken = -Double.infinity
    frames: while true {
        if !ended, let sample = output.copyNextSampleBuffer() {
            decode(sample)
        } else if !ended {
            ended = true
            if let session = decoder { VTDecompressionSessionWaitForAsynchronousFrames(session) }
        }
        guard let next = nextFrame(atEnd: ended) else {
            if ended { break frames }
            continue
        }
        let time = next.time
        let pixels = next.pixels
        // A frame late from the reordering, or one shown twice, is left out.
        if time < from - 1e-6 || time <= lastTaken + 1e-6 { continue }
        lastTaken = time
        let current = (time: time, pixels: pixels, half: toHalf(pixels))
        if let before = previous {
            let base = first ?? before.time
            first = base
            append(toCodec(before.half), at: before.time - base)
            frames += 1
            let span = time - before.time
            let scale = Int32(90_000)
            guard let a = VTFrameProcessorFrame(buffer: before.half, presentationTimeStamp: CMTime(seconds: before.time, preferredTimescale: scale)),
                  let b = VTFrameProcessorFrame(buffer: current.half, presentationTimeStamp: CMTime(seconds: time, preferredTimescale: scale))
            else { fail("No frames for the processor") }
            let outs = destinations.enumerated().map { i, pixels in
                VTFrameProcessorFrame(buffer: pixels, presentationTimeStamp: CMTime(seconds: before.time + span * Double(phases[i]), preferredTimescale: scale))!
            }
            guard let parameters = VTFrameRateConversionParameters(
                sourceFrame: a, nextFrame: b, opticalFlow: nil, interpolationPhase: phases,
                submissionMode: frames == 1 ? .random : .sequential, destinationFrames: outs)
            else { fail("No parameters for the processor") }
            let done = DispatchSemaphore(value: 0)
            var failure: Error?
            processor.process(parameters: parameters) { _, error in failure = error; done.signal() }
            done.wait()
            if let failure { fail("Frame rate conversion failed: \(failure)") }
            for (i, pixels) in destinations.enumerated() {
                append(toCodec(pixels), at: before.time - base + span * Double(phases[i]))
                frames += 1
            }
            let progress = Int(((time - from) / (to - from)) * 100)
            if progress > shownProgress {
                shownProgress = progress
                say("{\"progress\":\(Double(min(progress, 100)) / 100)}")
            }
        }
        if time >= to - 1e-6 {
            after = time
            break frames
        }
        previous = current
    }
    if reader.status == .failed && after == nil {
        // A read that failed before `to`: the stretch ends with the last frame it has.
        FileHandle.standardError.write("The video could be read only to \(previous?.time ?? from) s: \(reader.error?.localizedDescription ?? "unknown")\n".data(using: .utf8)!)
    }
    if after == nil, let last = previous {
        // The video ends before `to`: its last frame closes the stretch.
        let base = first ?? last.time
        first = base
        append(toCodec(last.half), at: last.time - base)
        frames += 1
        after = last.time
    }
    reader.cancelReading()
    if let session = decoder { VTDecompressionSessionInvalidate(session) }
    processor.endSession()
    guard let start = first, let end = after else { fail("The video has no frames from \(from) s on") }

    input.markAsFinished()
    writer.finishWriting { semaphore.signal() }
    semaphore.wait()
    guard writer.status == .completed else { fail("The stretch cannot be written: \(writer.error.map { "\($0)" } ?? "unknown")") }
    say("{\"from\":\(start),\"to\":\(end),\"frames\":\(frames),\"undecodable\":\(undecodable)}")
}
