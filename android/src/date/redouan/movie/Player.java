package date.redouan.movie;

import android.app.Activity;
import android.graphics.Color;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.DataReader;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.ParsableByteArray;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DecoderCounters;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.audio.AudioCapabilities;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.Extractor;
import androidx.media3.extractor.ExtractorInput;
import androidx.media3.extractor.ExtractorOutput;
import androidx.media3.extractor.PositionHolder;
import androidx.media3.extractor.SeekMap;
import androidx.media3.extractor.SeekPoint;
import androidx.media3.extractor.TrackOutput;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Plays the movie on a TV with Android's own video chip, behind the page. In the page, every picture would take a
 * detour through the graphics chip, which is too much for many TVs. src/page/tvplayer.js is the other half of this.
 */
final class Player implements androidx.media3.common.Player.Listener {
    interface Page {
        void hear(JSONObject x);
    }
    /** Loaded ahead in memory. The engine has more of the movie ready in its storage. */
    static final int AHEAD_MS = 30000, BACK_MS = 12000, MOST_BYTES = 32 << 20;
    final Handler ui = new Handler(Looper.getMainLooper());
    final Activity app;
    final FrameLayout root;
    final Page page;
    SurfaceView screen;
    ExoPlayer exo;
    Cues cues;
    int asked; // the page numbers what it asks, so it can tell an answer from before a skip
    int audio;
    String fit = "fit", trouble = "";
    VideoSize size = VideoSize.UNKNOWN;
    boolean live, told;
    long length, whole;
    /** For a movie with converted sound: where its pictures start, and where the page wants to be. */
    volatile long base;
    long want = -1;

    Player(Activity app, FrameLayout root, Page page) {
        this.app = app;
        this.root = root;
        this.page = page;
    }

    // dur: 0, or how long the movie is when the engine is converting its sound as it goes. There's nothing to skip to
    // outside what's loaded then, so the last seconds are kept too.
    void open(int n, String url, long at, int audio, long dur) {
        close();
        asked = n;
        this.audio = audio;
        live = dur > 0;
        whole = dur;
        // A little short, as it's only over after this.
        length = Math.max(1, dur - Math.max(0, at - 1000) - 3000);
        told = false;
        trouble = "";
        size = VideoSize.UNKNOWN;
        base = live ? -1 : 0;
        want = live ? at : -1;
        cues = new Cues();
        if (screen == null) {
            screen = new SurfaceView(app);
            root.addView(screen, 0, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        }
        screen.setVisibility(View.VISIBLE);
        // Only plain sound: Dolby passed on untouched can't be sped up a little, which keeps the two of you together.
        DefaultRenderersFactory chips = new DefaultRenderersFactory(app) {
            @Override
            protected AudioSink buildAudioSink(android.content.Context c, boolean fl, boolean params) {
                return new DefaultAudioSink.Builder(c)
                        .setAudioCapabilities(AudioCapabilities.DEFAULT_AUDIO_CAPABILITIES)
                        .build();
            }
        }.setEnableDecoderFallback(true);
        exo = new ExoPlayer.Builder(app, chips)
                      .setLoadControl(new DefaultLoadControl.Builder()
                                              .setBufferDurationsMs(AHEAD_MS, AHEAD_MS, 1000, 2000)
                                              .setTargetBufferBytes(MOST_BYTES)
                                              .setPrioritizeTimeOverSizeThresholds(false)
                                              .setBackBuffer(live ? BACK_MS : 0, true)
                                              .build())
                      .setAudioAttributes(new AudioAttributes.Builder()
                                                  .setUsage(C.USAGE_MEDIA)
                                                  .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                                                  .build(),
                              true)
                      .build();
        exo.addListener(this);
        exo.setVideoSurfaceView(screen);
        // The engine answers as soon as it has the part, however long that takes.
        DefaultHttpDataSource.Factory web =
                new DefaultHttpDataSource.Factory().setConnectTimeoutMs(10000).setReadTimeoutMs(3600000);
        final Cues mine = cues;
        ProgressiveMediaSource.Factory how = new ProgressiveMediaSource.Factory(web, () -> {
            Extractor[] all = new DefaultExtractorsFactory().setTextTrackTranscodingEnabled(false).createExtractors();
            for (int i = 0; i < all.length; i++) all[i] = new Listening(all[i], mine, live);
            return all;
        });
        exo.setMediaSource(how.createMediaSource(MediaItem.fromUri(Uri.parse(url))), live ? 0 : Math.max(0, at));
        exo.prepare();
        ui.removeCallbacks(often);
        ui.post(often);
    }
    void close() {
        ui.removeCallbacks(often);
        if (exo != null) {
            exo.removeListener(this); // its last words aren't about the next movie
            exo.release();
        }
        exo = null;
        if (screen != null) screen.setVisibility(View.GONE);
    }
    void play(boolean on) {
        if (exo != null) exo.setPlayWhenReady(on);
    }
    void seek(int n, long at) {
        asked = n;
        if (exo == null) return;
        want = at;
        if (live)
            arrive();
        else {
            exo.seekTo(at);
            want = -1;
        }
        tell();
    }
    void rate(float r) {
        if (exo != null) exo.setPlaybackParameters(new PlaybackParameters(r));
    }
    /** The page is showing something else. */
    void show(boolean on) {
        if (screen != null && exo != null) screen.setVisibility(on ? View.VISIBLE : View.GONE);
    }

    // Converted sound starts at the picture before the wanted place. Go on to it once it's loaded.
    void arrive() {
        if (!live || want < 0 || base < 0 || exo == null) return;
        long to = Math.max(0, want - base / 1000);
        if (Math.abs(exo.getCurrentPosition() - to) < 40)
            want = -1;
        else if (exo.getPlaybackState() != androidx.media3.common.Player.STATE_IDLE
                && exo.getBufferedPosition() > to + 200) {
            want = -1;
            exo.seekTo(to);
        }
    }

    final Runnable often = new Runnable() {
        public void run() {
            tell();
            ui.postDelayed(this, 500);
        }
    };
    void tell() {
        if (exo == null) return;
        arrive();
        try {
            int s = exo.getPlaybackState();
            boolean ready = s == androidx.media3.common.Player.STATE_READY && want < 0;
            DecoderCounters d = exo.getVideoDecoderCounters();
            long start = live ? Math.max(0, base) / 1000 : 0, all = exo.getDuration(),
                 from = live ? start + Math.max(0, exo.getCurrentPosition() - BACK_MS + 1000) : 0;
            if (d != null) d.ensureUpdated();
            page.hear(new JSONObject()
                              .put("n", asked)
                              .put("is",
                                      trouble.length() > 0                                     ? "trouble"
                                              : s == androidx.media3.common.Player.STATE_ENDED ? "over"
                                              : ready                                          ? "ready"
                                                                                               : "loading")
                              .put("on", exo.isPlaying() && want < 0)
                              .put("want", exo.getPlayWhenReady())
                              .put("at", want >= 0 ? want : start + exo.getCurrentPosition())
                              .put("now", System.currentTimeMillis())
                              .put("from", from)
                              .put("to",
                                      live && exo.getBufferedPosition() >= length ? whole
                                                                                  : start + exo.getBufferedPosition())
                              .put("dur", live || all == C.TIME_UNSET ? 0 : all)
                              .put("w", size.width)
                              .put("h", size.height)
                              .put("shown", d == null ? 0 : d.renderedOutputBufferCount)
                              .put("missed", d == null ? 0 : d.droppedBufferCount)
                              .put("chip", chip())
                              .put("trouble", trouble)
                              .put("cues", cues.take()));
        } catch (JSONException e) {
            System.err.println("Player: " + e);
        }
    }
    String chip() {
        Format f = exo.getVideoFormat();
        return f == null ? "" : String.valueOf(f.sampleMimeType).replace("video/", "");
    }

    @Override
    public void onPlaybackStateChanged(int s) {
        tell();
    }
    @Override
    public void onIsPlayingChanged(boolean on) {
        tell();
    }
    @Override
    public void onPlayWhenReadyChanged(boolean on, int why) {
        tell();
    }
    @Override
    public void onVideoSizeChanged(VideoSize s) {
        size = s;
        fit(fit);
        tell();
    }
    @Override
    public void onPlayerError(PlaybackException e) {
        Throwable t = e.getCause() == null ? e : e.getCause();
        fail(e.errorCode >= 5000 && e.errorCode < 6000 ? "sound" : "video", e.getErrorCodeName() + " " + t);
    }
    void fail(String what, String why) {
        System.err.println("Player: " + what + ": " + why);
        trouble = what;
        tell();
    }
    @Override
    public void onTracksChanged(Tracks all) {
        if (exo == null || all.isEmpty() || told) return;
        told = true; // choosing a sound track brings us here again
        List<Tracks.Group> sounds = new ArrayList<>();
        boolean video = false;
        for (Tracks.Group g : all.getGroups()) {
            if (g.getType() == C.TRACK_TYPE_AUDIO) sounds.add(g);
            if (g.getType() == C.TRACK_TYPE_VIDEO) video |= g.isSupported(true);
        }
        if (!video) {
            fail("video", "this TV has no decoder for it");
            return;
        }
        if (sounds.isEmpty()) return;
        Tracks.Group g = sounds.get(Math.min(audio, sounds.size() - 1));
        if (!g.isSupported(true)) {
            fail("sound", "no decoder for " + g.getTrackFormat(0).sampleMimeType);
            return;
        }
        if (sounds.size() > 1)
            exo.setTrackSelectionParameters(
                    exo.getTrackSelectionParameters()
                            .buildUpon()
                            .setOverrideForType(new TrackSelectionOverride(g.getMediaTrackGroup(), 0))
                            .build());
    }

    /** Screen fit, like the page does it. */
    void fit(String how) {
        fit = how;
        if (screen == null) return;
        float w = root.getWidth(), h = root.getHeight(),
              shape = size.height == 0 ? w / h : size.width * size.pixelWidthHeightRatio / size.height;
        if (w == 0 || h == 0) return;
        if (how.equals("r169")) shape = 16f / 9;
        if (how.equals("r43")) shape = 4f / 3;
        boolean wider = shape > w / h;
        if (how.equals("fill")) wider = !wider;
        int a = Math.round(wider ? w : h * shape), b = Math.round(wider ? w / shape : h);
        if (how.equals("stretch")) {
            a = (int) w;
            b = (int) h;
        }
        ViewGroup.LayoutParams now = screen.getLayoutParams();
        if (now.width == a && now.height == b) return;
        now.width = a;
        now.height = b;
        screen.setLayoutParams(now);
    }

    /** What this TV's video chip can play, as the most lines it manages for each kind. 0 if it has no chip for it. */
    static String chips() {
        JSONObject out = new JSONObject();
        String[] kinds = {"h264", "video/avc", "hevc", "video/hevc", "vp9", "video/x-vnd.on2.vp9", "av1", "video/av01"};
        try {
            for (int k = 0; k < kinds.length; k += 2) {
                int most = 0;
                boolean ten = false;
                for (MediaCodecInfo c : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                    String n = c.getName().toLowerCase(Locale.ROOT);
                    if (c.isEncoder() || n.startsWith("omx.google.") || n.startsWith("c2.android.")) continue;
                    for (String t : c.getSupportedTypes()) {
                        if (!t.equalsIgnoreCase(kinds[k + 1])) continue;
                        MediaCodecInfo.CodecCapabilities can = c.getCapabilitiesForType(t);
                        for (int[] s : new int[][] {{1280, 720}, {1920, 1080}, {3840, 2160}})
                            if (can.getVideoCapabilities().areSizeAndRateSupported(s[0], s[1], 24))
                                most = Math.max(most, s[1]);
                        for (MediaCodecInfo.CodecProfileLevel p : can.profileLevels)
                            ten |= kinds[k].equals("hevc") && p.profile == 2; // Main10
                    }
                }
                out.put(kinds[k], most);
                if (kinds[k].equals("hevc")) out.put("ten", ten);
            }
        } catch (Exception e) {
            System.err.println("Video chip: " + e);
        }
        return out.toString();
    }

    /**
     * The subtitles inside the movie, collected while it loads. The page draws them, so their size and timing can
     * change.
     */
    static final class Cues {
        final List<JSONArray> fresh = new ArrayList<>();
        synchronized void add(int track, String kind, long at, byte[] what) {
            fresh.add(new JSONArray().put(track).put(kind).put(at / 1000).put(
                    new String(what, java.nio.charset.StandardCharsets.UTF_8)));
        }
        synchronized JSONArray take() {
            JSONArray all = new JSONArray();
            for (JSONArray x : fresh) all.put(x);
            fresh.clear();
            return all;
        }
    }
    static String textKind(Format f) {
        String t = String.valueOf(f.sampleMimeType);
        return t.equals("application/x-subrip")            ? "srt"
                : t.equals("text/x-ssa")                   ? "ass"
                : t.equals("text/vtt")                     ? "srt"
                : t.equals("application/x-quicktime-tx3g") ? "tx3g"
                                                           : null;
    }

    /** Reads the movie as usual, but hands the subtitles to the page. */
    final class Listening implements Extractor {
        final Extractor real;
        final Cues to;
        final boolean shift;
        Listening(Extractor real, Cues to, boolean shift) {
            this.real = real;
            this.to = to;
            this.shift = shift;
        }
        @Override
        public boolean sniff(ExtractorInput in) throws IOException {
            return real.sniff(in);
        }
        @Override
        public int read(ExtractorInput in, PositionHolder at) throws IOException {
            return real.read(in, at);
        }
        @Override
        public void seek(long position, long time) {
            real.seek(position, time);
        }
        @Override
        public void release() {
            real.release();
        }
        @Override
        public Extractor getUnderlyingImplementation() {
            return real.getUnderlyingImplementation();
        }
        @Override
        public void init(final ExtractorOutput out) {
            final int[] texts = {0};
            real.init(new ExtractorOutput() {
                final android.util.SparseArray<TrackOutput> mine = new android.util.SparseArray<>();
                @Override
                public TrackOutput track(int id, int type) {
                    if (type == C.TRACK_TYPE_TEXT) {
                        if (mine.get(id) == null) mine.put(id, new Text(texts[0]++, to));
                        return mine.get(id);
                    }
                    TrackOutput t = out.track(id, type);
                    return shift ? new Shifted(t) : t;
                }
                @Override
                public void endTracks() {
                    out.endTracks();
                }
                // So the player can move inside what's loaded
                @Override
                public void seekMap(final SeekMap m) {
                    out.seekMap(!shift ? m : new SeekMap() {
                        @Override
                        public boolean isSeekable() {
                            return true;
                        }
                        @Override
                        public long getDurationUs() {
                            return length * 1000; // without it, every skip would start from the beginning
                        }
                        @Override
                        public SeekPoints getSeekPoints(long t) {
                            return new SeekPoints(new SeekPoint(0, 0));
                        }
                    });
                }
            });
        }
    }
    /** The player counts from 0, and the movie from where it was opened. */
    final class Shifted implements TrackOutput {
        final TrackOutput real;
        Shifted(TrackOutput real) { this.real = real; }
        @Override
        public void format(Format f) {
            real.format(f);
        }
        @Override
        public int sampleData(DataReader in, int n, boolean end, int part) throws IOException {
            return real.sampleData(in, n, end, part);
        }
        @Override
        public void sampleData(ParsableByteArray in, int n, int part) {
            real.sampleData(in, n, part);
        }
        @Override
        public void sampleMetadata(long at, int flags, int size, int offset, CryptoData c) {
            if (base < 0) base = Math.max(0, at - 500000); // sound and picture don't start at exactly the same time
            real.sampleMetadata(at - base, flags, size, offset, c);
        }
    }
    static final class Text implements TrackOutput {
        final int track;
        final Cues to;
        String kind;
        ByteArrayOutputStream got = new ByteArrayOutputStream();
        Text(int track, Cues to) {
            this.track = track;
            this.to = to;
        }
        @Override
        public void format(Format f) {
            kind = textKind(f);
        }
        @Override
        public int sampleData(DataReader in, int n, boolean end, int part) throws IOException {
            byte[] b = new byte[Math.min(n, 8192)];
            int k = in.read(b, 0, b.length);
            if (k == C.RESULT_END_OF_INPUT) {
                if (end) return k;
                throw new EOFException();
            }
            got.write(b, 0, k);
            return k;
        }
        @Override
        public void sampleData(ParsableByteArray in, int n, int part) {
            byte[] b = new byte[n];
            in.readBytes(b, 0, n);
            got.write(b, 0, n);
        }
        @Override
        public void sampleMetadata(long at, int flags, int size, int offset, CryptoData c) {
            byte[] all = got.toByteArray();
            int from = all.length - offset - size;
            got.reset();
            got.write(all, all.length - offset, offset);
            if (kind == null || from < 0) return; // pictures can't be shown
            byte[] x = java.util.Arrays.copyOfRange(all, from, from + size);
            if (kind.equals("tx3g")) // its length, the text, and how it should look
                x = x.length < 2
                        ? new byte[0]
                        : java.util.Arrays.copyOfRange(x, 2, Math.min(x.length, 2 + ((x[0] & 255) << 8 | x[1] & 255)));
            to.add(track, kind, at, x);
        }
    }
}
