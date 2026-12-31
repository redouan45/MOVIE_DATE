// Movie Date for Mac: runs the program hidden, and sits in the menu bar.
#import <Cocoa/Cocoa.h>
#include <spawn.h>
extern char **environ;
static NSString *const URL_ = @"http://localhost:8798/", *const API = @"http://127.0.0.1:8798/",
                       *const AGENT = @"com.redouan.moviedate";

@interface App : NSObject <NSApplicationDelegate, NSMenuDelegate>
@property NSStatusItem *item;
@property NSTask *task;
@property NSMenuItem *login, *update;
@property BOOL ready, wanted, quitting;
@property int fails;
@property NSDate *lastFail;
@property NSString *link;
@property NSTimer *poll;
@end

@implementation App
- (void)ask:(NSString *)path body:(NSString *)body then:(void (^)(BOOL ok))then {
    NSMutableURLRequest *r =
        [NSMutableURLRequest requestWithURL:[NSURL URLWithString:[API stringByAppendingString:path]]
                                cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                            timeoutInterval:2];
    [r setValue:@"1" forHTTPHeaderField:@"x-movie-date"];
    if (body) {
        r.HTTPMethod = @"POST";
        r.HTTPBody = [body dataUsingEncoding:NSUTF8StringEncoding];
    }
    [[NSURLSession.sharedSession dataTaskWithRequest:r
                                   completionHandler:^(NSData *d, NSURLResponse *x, NSError *e) {
                                     BOOL ok = d && [[[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding]
                                                        containsString:@"movie-date"];
                                     dispatch_async(dispatch_get_main_queue(), ^{
                                       if (then) then(ok);
                                     });
                                   }] resume];
}
// Chrome and Edge handle the most video formats, so they come before the usual browser.
- (void)show:(NSString *)url {
    NSURL *u = [NSURL URLWithString:url];
    NSWorkspace *w = NSWorkspace.sharedWorkspace;
    for (NSString *b in @[ @"com.google.Chrome", @"com.microsoft.edgemac", @"com.brave.Browser" ]) {
        NSURL *app = [w URLForApplicationWithBundleIdentifier:b];
        if (!app) continue;
        [w openURLs:@[ u ]
            withApplicationAtURL:app
                   configuration:[NSWorkspaceOpenConfiguration configuration]
               completionHandler:^(NSRunningApplication *a, NSError *e) {
                 if (e) dispatch_async(dispatch_get_main_queue(), ^{ [w openURL:u]; });
               }];
        return;
    }
    [w openURL:u];
}
- (void)openPage {
    if (!self.ready) {
        self.wanted = YES;
        return;
    }
    if (!self.link) return [self show:URL_];
    NSString *l = self.link;
    self.link = nil;
    [self ask:@"link" body:l then:^(BOOL ok) { [self show:ok ? [URL_ stringByAppendingString:@"#link"] : URL_]; }];
}

// ---- open at login: one small file in the user's own LaunchAgents folder, which works on old and new Macs
- (NSString *)agentFile {
    return [NSHomeDirectory()
        stringByAppendingPathComponent:[NSString stringWithFormat:@"Library/LaunchAgents/%@.plist", AGENT]];
}
- (BOOL)atLogin {
    return [NSFileManager.defaultManager fileExistsAtPath:self.agentFile];
}
- (void)setAtLogin:(BOOL)on {
    if (!on) {
        [NSFileManager.defaultManager removeItemAtPath:self.agentFile error:nil];
        return;
    }
    [NSFileManager.defaultManager createDirectoryAtPath:self.agentFile.stringByDeletingLastPathComponent
                            withIntermediateDirectories:YES
                                             attributes:nil
                                                  error:nil];
    [@{
        @"Label" : AGENT,
        @"ProgramArguments" : @[ NSBundle.mainBundle.executablePath, @"--quiet" ],
        @"RunAtLoad" : @YES,
        @"ProcessType" : @"Interactive"
    } writeToFile:self.agentFile
        atomically:YES];
}
- (void)toggleLogin {
    self.atLogin = !self.atLogin;
}
// ---- new versions: the page shows how it goes, and update.sh swaps the two apps after this one has closed
- (void)updatePage {
    [self show:[URL_ stringByAppendingString:@"#update"]];
}
- (void)swap {
    NSString *from = [NSBundle.mainBundle pathForResource:@"update" ofType:@"sh"],
             *to = [NSHomeDirectory() stringByAppendingPathComponent:@".movie-date/update/update.sh"];
    NSFileManager *f = NSFileManager.defaultManager;
    [f removeItemAtPath:to error:nil];
    [f copyItemAtPath:from toPath:to error:nil];
    char pid[12];
    snprintf(pid, sizeof pid, "%d", getpid());
    char *const a[] = {"/bin/bash", (char *)to.fileSystemRepresentation,
                       (char *)NSBundle.mainBundle.bundlePath.fileSystemRepresentation, pid, NULL};
    posix_spawnattr_t s;
    posix_spawnattr_init(&s);
    posix_spawnattr_setflags(&s, POSIX_SPAWN_SETSID);
    pid_t p;
    posix_spawn(&p, a[0], NULL, &s, a, environ);  // a session of its own, or it would end with this app
    [NSApp terminate:nil];
}
- (void)menuNeedsUpdate:(NSMenu *)m {
    self.update.title = @"Check for Updates";
    if (self.ready)[[NSURLSession.sharedSession
          dataTaskWithURL:[NSURL URLWithString:[API stringByAppendingString:@"update"]]
        completionHandler:^(NSData *d, NSURLResponse *r, NSError *e) {
          NSDictionary *x = d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:nil] : nil;
          NSString *v = [x isKindOfClass:NSDictionary.class] ? x[@"latest"] : nil;
          if ([v isKindOfClass:NSString.class] && v.length)
              dispatch_async(dispatch_get_main_queue(),
                             ^{ self.update.title = [@"Update to " stringByAppendingString:v]; });
        }] resume]
        ;
    self.login.state = self.atLogin ? NSControlStateValueOn : NSControlStateValueOff;
}

// ---- the program itself
- (void)launch {
    NSString *home = NSHomeDirectory(), *box = NSBundle.mainBundle.bundlePath,
             *dir = [home stringByAppendingPathComponent:@".movie-date"],
             *log = [dir stringByAppendingPathComponent:@"log.txt"];
    [NSFileManager.defaultManager createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    if (!self.fails) [NSData.data writeToFile:log atomically:YES];
    NSTask *t = [NSTask new];
    t.executableURL = [NSURL fileURLWithPath:[box stringByAppendingPathComponent:@"Contents/MacOS/node"]];
    t.arguments = @[ [box stringByAppendingPathComponent:@"Contents/Resources/app/helper.cjs"] ];
    NSMutableDictionary *env = NSProcessInfo.processInfo.environment.mutableCopy;
    [env addEntriesFromDictionary:@{
        @"NO_OPEN" : @"1",
        @"MOVIEDATE_TRAY" : @"1",
        @"MOVIEDATE_APP" : box,
        @"PORT" : @"8798",
        @"MOVIEDATE_FFMPEG" : [box stringByAppendingPathComponent:@"Contents/MacOS/ffmpeg"],
        @"MOVIEDATE_LIBRARY" : [home stringByAppendingPathComponent:@"Movies/cashed_movies"]
    }];
    t.environment = env;
    NSFileHandle *out = [NSFileHandle fileHandleForWritingAtPath:log];
    [out seekToEndOfFile];
    if (out) {
        t.standardOutput = out;
        t.standardError = out;
    }
    t.standardInput = NSFileHandle.fileHandleWithNullDevice;
    t.terminationHandler = ^(NSTask *x) { dispatch_async(dispatch_get_main_queue(), ^{ [self gone:x]; }); };
    NSError *e = nil;
    if (![t launchAndReturnError:&e]) {
        [self say:@"Movie Date couldn’t start" more:e.localizedDescription];
        [NSApp terminate:nil];
        return;
    }
    self.task = t;
    [self.poll invalidate];
    self.poll = [NSTimer scheduledTimerWithTimeInterval:.4
                                                repeats:YES
                                                  block:^(NSTimer *p) {
                                                    [self ask:@"hello"
                                                         body:nil
                                                         then:^(BOOL ok) {
                                                           if (ok && p.valid) {
                                                               [p invalidate];
                                                               [self up];
                                                           }
                                                         }];
                                                  }];
}
- (void)up {
    self.ready = YES;
    self.item.button.appearsDisabled = NO;
    if (self.wanted) {
        self.wanted = NO;
        [self openPage];
    }
    if (![NSUserDefaults.standardUserDefaults boolForKey:@"Welcomed"]) {
        [NSUserDefaults.standardUserDefaults setBool:YES forKey:@"Welcomed"];
        [self say:@"Movie Date stays in the menu bar"
             more:@"Look for the two seats at the top of the screen. Click them to open Movie Date, to open it at "
                  @"login, or to quit.\n\nYour movies are saved in your Movies folder, in cashed_movies."];
    }
}
- (void)gone:(NSTask *)t {
    if (self.quitting) {
        [NSApp replyToApplicationShouldTerminate:YES];
        return;
    }
    if (t.terminationReason == NSTaskTerminationReasonExit && t.terminationStatus == 42) {
        self.task = nil;
        [self swap];
        return;
    }
    self.task = nil;
    self.ready = NO;
    self.item.button.appearsDisabled = YES;
    [self.poll invalidate];
    if (self.lastFail && -self.lastFail.timeIntervalSinceNow > 300) self.fails = 0;
    self.lastFail = NSDate.date;
    if (++self.fails <= 3) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
          if (!self.task && !self.quitting) [self launch];
        });
        return;
    }  // it stopped by itself: start it again
    [self say:@"Movie Date keeps stopping"
         more:@"The reason is in log.txt, in the hidden .movie-date folder of your home folder."];
    [NSApp terminate:nil];
}
- (void)say:(NSString *)a more:(NSString *)b {
    [NSApp activateIgnoringOtherApps:YES];
    NSAlert *x = [NSAlert new];
    x.messageText = a;
    x.informativeText = b ?: @"";
    [x runModal];
}

- (void)applicationWillFinishLaunching:(NSNotification *)n {
    self.wanted = ![NSProcessInfo.processInfo.arguments containsObject:@"--quiet"];
}
- (void)application:(NSApplication *)a openURLs:(NSArray<NSURL *> *)urls {
    for (NSURL *u in urls)
        if ([u.scheme.lowercaseString isEqual:@"magnet"]) {
            self.link = u.absoluteString;
            [self openPage];
        }
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)a hasVisibleWindows:(BOOL)f {
    [self openPage];
    return NO;
}
- (void)applicationDidFinishLaunching:(NSNotification *)n {
    for (NSRunningApplication *r in
         [NSRunningApplication runningApplicationsWithBundleIdentifier:NSBundle.mainBundle.bundleIdentifier])
        if (![r isEqual:NSRunningApplication.currentApplication]) {
            if (self.wanted) [self show:URL_];
            exit(0);
        }
    NSString *p = NSBundle.mainBundle.bundlePath;
    if ([p hasPrefix:@"/Volumes/"] || [p containsString:@"/AppTranslocation/"]) {
        [self say:@"Install Movie Date first"
             more:@"Drag Movie Date into your Applications folder, then open it from there."];
        exit(0);
    }
    self.item = [NSStatusBar.systemStatusBar statusItemWithLength:NSSquareStatusItemLength];
    NSImage *i = [NSImage imageNamed:@"menu"];
    i.size = NSMakeSize(18, 18);
    i.template = YES;
    self.item.button.image = i;
    self.item.button.toolTip = @"Movie Date";
    self.item.button.appearsDisabled = YES;
    [self.item.button setAccessibilityLabel:@"Movie Date"];
    NSMenu *m = [NSMenu new];
    m.delegate = self;
    [[m addItemWithTitle:@"Open Movie Date" action:@selector(openPage) keyEquivalent:@""] setTarget:self];
    self.login = [m addItemWithTitle:@"Open at Login" action:@selector(toggleLogin) keyEquivalent:@""];
    self.login.target = self;
    self.update = [m addItemWithTitle:@"Check for Updates" action:@selector(updatePage) keyEquivalent:@""];
    self.update.target = self;
    [m addItem:NSMenuItem.separatorItem];
    [m addItemWithTitle:@"Quit Movie Date" action:@selector(terminate:) keyEquivalent:@"q"];
    self.item.menu = m;
    if (self.atLogin) self.atLogin = YES;  // keeps working if the app was moved
    [self ask:@"hello"
         body:nil
         then:^(BOOL old) {
           if (old) {
               if (self.wanted)
                   [self say:@"An older Movie Date is still running"
                        more:@"Close its Terminal window, then open Movie Date again."];
               exit(0);
           }
           [self launch];
         }];
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)a {
    if (!self.task.running) return NSTerminateNow;
    self.quitting = YES;
    [self ask:@"quit" body:@"" then:nil];
    // Runs even while the app is waiting to close.
    NSTimer *t = [NSTimer timerWithTimeInterval:4
                                        repeats:NO
                                          block:^(NSTimer *x) {
                                            [self.task terminate];
                                            [NSApp replyToApplicationShouldTerminate:YES];
                                          }];
    [NSRunLoop.mainRunLoop addTimer:t forMode:NSRunLoopCommonModes];
    return NSTerminateLater;
}
@end

int main(void) {
    @autoreleasepool {
        NSApplication *a = NSApplication.sharedApplication;
        static App *d;
        d = [App new];
        a.delegate = d;
        [a setActivationPolicy:NSApplicationActivationPolicyAccessory];
        [a run];
    }
    return 0;
}
