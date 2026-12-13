#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>
#import <objc/runtime.h>
#import <node_api.h>

static napi_threadsafe_function gTsfn = NULL;
static NSMutableSet<Class> *gSwizzled = nil;

static void vd_emitPayload(NSDictionary *dict) {
    if (gTsfn == NULL) return;
    void *ptr = (__bridge_retained void *)dict;
    napi_call_threadsafe_function(gTsfn, ptr, napi_tsfn_nonblocking);
}

static void vd_callJs(napi_env env, napi_value js_cb, void *ctx, void *data) {
    if (data == NULL) return;
    NSDictionary *dict = (__bridge_transfer NSDictionary *)data;
    if (env == NULL || js_cb == NULL) {
        return;
    }
    @autoreleasepool {
        napi_value global;
        if (napi_get_global(env, &global) != napi_ok) return;

        NSString *type = dict[@"type"];
        napi_value jsObj;
        if (napi_create_object(env, &jsObj) != napi_ok) return;

        napi_value valType;
        if (napi_create_string_utf8(env, type ? [type UTF8String] : "", NAPI_AUTO_LENGTH, &valType) == napi_ok) {
            napi_set_named_property(env, jsObj, "type", valType);
        }

        if ([type isEqualToString:@"dragstate"]) {
            BOOL active = [dict[@"active"] boolValue];
            napi_value valActive;
            if (napi_get_boolean(env, active, &valActive) == napi_ok) {
                napi_set_named_property(env, jsObj, "active", valActive);
            }
        } else if ([type isEqualToString:@"drop"]) {
            NSString *dir = dict[@"dir"];
            NSArray<NSString *> *files = dict[@"files"];
            BOOL fromOutlook = [dict[@"fromOutlook"] boolValue];
            NSString *html = dict[@"html"];
            NSString *text = dict[@"text"];
            NSString *error = dict[@"error"];

            napi_value valDir;
            if (napi_create_string_utf8(env, dir ? [dir UTF8String] : "", NAPI_AUTO_LENGTH, &valDir) == napi_ok) {
                napi_set_named_property(env, jsObj, "dir", valDir);
            }

            napi_value valFiles;
            if (napi_create_array_with_length(env, files ? files.count : 0, &valFiles) == napi_ok) {
                for (NSUInteger i = 0; i < files.count; i++) {
                    napi_value valFile;
                    if (napi_create_string_utf8(env, [files[i] UTF8String], NAPI_AUTO_LENGTH, &valFile) == napi_ok) {
                        napi_set_element(env, valFiles, (uint32_t)i, valFile);
                    }
                }
                napi_set_named_property(env, jsObj, "files", valFiles);
            }

            napi_value valFromOutlook;
            if (napi_get_boolean(env, fromOutlook, &valFromOutlook) == napi_ok) {
                napi_set_named_property(env, jsObj, "fromOutlook", valFromOutlook);
            }

            napi_value valHtml;
            if (napi_create_string_utf8(env, html ? [html UTF8String] : "", NAPI_AUTO_LENGTH, &valHtml) == napi_ok) {
                napi_set_named_property(env, jsObj, "html", valHtml);
            }

            napi_value valText;
            if (napi_create_string_utf8(env, text ? [text UTF8String] : "", NAPI_AUTO_LENGTH, &valText) == napi_ok) {
                napi_set_named_property(env, jsObj, "text", valText);
            }

            napi_value valError;
            if (napi_create_string_utf8(env, error ? [error UTF8String] : "", NAPI_AUTO_LENGTH, &valError) == napi_ok) {
                napi_set_named_property(env, jsObj, "error", valError);
            }
        }

        napi_value result;
        napi_call_function(env, global, js_cb, 1, &jsObj, &result);
    }
}

static NSArray<NSString *> *vd_extraDraggedTypes(void) {
    NSArray *receiverTypes = nil;
    if (@available(macOS 10.13, *)) {
        receiverTypes = [NSFilePromiseReceiver readableDraggedTypes];
    }
    NSMutableArray *types = [NSMutableArray array];
    if (receiverTypes) {
        [types addObjectsFromArray:receiverTypes];
    }
    [types addObjectsFromArray:@[
        @"NSFilesPromisePboardType",
        @"public.email-message",
        @"com.apple.mail.email",
        @"com.microsoft.outlook.oge.message"
    ]];
    return types;
}

static BOOL vd_hasOutlookType(NSPasteboard *pb) {
    for (NSString *t in pb.types) {
        NSString *lower = [t lowercaseString];
        if ([lower hasPrefix:@"com.microsoft.outlook"] || [lower hasPrefix:@"com.microsoft.entourage"]) {
            return YES;
        }
    }
    return NO;
}

static BOOL vd_shouldInterceptDrag(NSPasteboard *pb) {
    NSArray<NSURL *> *urls = [pb readObjectsForClasses:@[[NSURL class]] options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES}];
    if (urls && urls.count > 0) {
        return NO;
    }
    if (@available(macOS 10.13, *)) {
        if ([pb canReadObjectForClasses:@[[NSFilePromiseReceiver class]] options:nil]) {
            return YES;
        }
    }
    if ([pb.types containsObject:@"NSFilesPromisePboardType"] ||
        [pb.types containsObject:@"public.email-message"] ||
        [pb.types containsObject:@"com.apple.mail.email"] ||
        vd_hasOutlookType(pb)) {
        return YES;
    }
    return NO;
}

static void vd_emitDrop(NSString *destDir, NSArray<NSString *> *paths, BOOL fromOutlook, NSString *htmlStr, NSString *textStr, NSString *errStr) {
    NSDictionary *dict = @{
        @"type": @"drop",
        @"dir": destDir ?: @"",
        @"files": paths ?: @[],
        @"fromOutlook": @(fromOutlook),
        @"html": htmlStr ?: @"",
        @"text": textStr ?: @"",
        @"error": errStr ?: @""
    };
    vd_emitPayload(dict);
}

static void vd_handleDrop(id<NSDraggingInfo> sender) {
    NSDictionary *dragOff = @{ @"type": @"dragstate", @"active": @NO };
    vd_emitPayload(dragOff);

    NSPasteboard *pb = [sender draggingPasteboard];
    BOOL fromOutlook = vd_hasOutlookType(pb);
    NSString *htmlStr = [pb stringForType:NSPasteboardTypeHTML];
    NSString *textStr = [pb stringForType:NSPasteboardTypeString];

    NSString *destDir = [NSTemporaryDirectory() stringByAppendingPathComponent:[NSString stringWithFormat:@"vd-drop-%@", [[NSUUID UUID] UUIDString]]];
    NSFileManager *fm = [NSFileManager defaultManager];
    NSError *dirError = nil;
    [fm createDirectoryAtPath:destDir withIntermediateDirectories:YES attributes:nil error:&dirError];
    NSURL *destURL = [NSURL fileURLWithPath:destDir isDirectory:YES];

    if (@available(macOS 10.13, *)) {
        NSArray<NSFilePromiseReceiver *> *receivers = [pb readObjectsForClasses:@[[NSFilePromiseReceiver class]] options:nil];
        if (receivers && receivers.count > 0) {
            NSOperationQueue *queue = [[NSOperationQueue alloc] init];
            queue.maxConcurrentOperationCount = 4;
            NSMutableArray<NSString *> *paths = [NSMutableArray array];
            dispatch_group_t group = dispatch_group_create();

            for (NSFilePromiseReceiver *rec in receivers) {
                dispatch_group_enter(group);
                [rec receivePromisedFilesAtDestination:destURL options:@{} operationQueue:queue reader:^(NSURL *fileURL, NSError *error) {
                    if (fileURL && !error) {
                        @synchronized (paths) {
                            [paths addObject:fileURL.path];
                        }
                    }
                    dispatch_group_leave(group);
                }];
            }

            dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
                long waitResult = dispatch_group_wait(group, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(8.0 * NSEC_PER_SEC)));
                NSMutableArray<NSString *> *collected = [NSMutableArray array];
                @synchronized (paths) {
                    [collected addObjectsFromArray:paths];
                }
                NSString *errStr = (waitResult != 0) ? @"Timeout receiving file promises" : @"";
                dispatch_async(dispatch_get_main_queue(), ^{
                    vd_emitDrop(destDir, collected, fromOutlook, htmlStr, textStr, errStr);
                });
            });
            return;
        }
    }

    if ([pb.types containsObject:@"NSFilesPromisePboardType"]) {
        [sender namesOfPromisedFilesDroppedAtDestination:destURL];
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
            NSMutableArray<NSString *> *paths = [NSMutableArray array];
            for (int attempt = 0; attempt < 60; attempt++) {
                usleep(50000);
                NSArray *contents = [[NSFileManager defaultManager] contentsOfDirectoryAtPath:destDir error:nil];
                if (contents && contents.count > 0) {
                    for (NSString *name in contents) {
                        NSString *full = [destDir stringByAppendingPathComponent:name];
                        NSDictionary *attr = [[NSFileManager defaultManager] attributesOfItemAtPath:full error:nil];
                        if ([attr fileSize] > 0) {
                            [paths addObject:full];
                        }
                    }
                    if (paths.count > 0) break;
                }
            }
            dispatch_async(dispatch_get_main_queue(), ^{
                vd_emitDrop(destDir, paths, fromOutlook, htmlStr, textStr, @"");
            });
        });
        return;
    }

    NSData *raw = [pb dataForType:@"public.email-message"];
    if (!raw) {
        raw = [pb dataForType:@"com.apple.mail.email"];
    }
    NSMutableArray<NSString *> *paths = [NSMutableArray array];
    if (raw && raw.length > 0) {
        NSString *emlPath = [destDir stringByAppendingPathComponent:@"message.eml"];
        [raw writeToFile:emlPath atomically:YES];
        [paths addObject:emlPath];
    }
    vd_emitDrop(destDir, paths, fromOutlook, htmlStr, textStr, @"");
}

static void vd_hookView(NSView *view) {
    if (!view) return;
    if (view.registeredDraggedTypes.count > 0 ||
        [NSStringFromClass([view class]) containsString:@"WebContentsView"] ||
        [NSStringFromClass([view class]) containsString:@"BridgedContentView"]) {
        
        Class cls = [view class];
        BOOL already = NO;
        for (Class c = cls; c && c != [NSView class]; c = class_getSuperclass(c)) {
            if ([gSwizzled containsObject:c]) {
                already = YES;
                break;
            }
        }

        if (!already) {
            if (!gSwizzled) {
                gSwizzled = [[NSMutableSet alloc] init];
            }
            [gSwizzled addObject:cls];

            // Swizzle methods
            SEL selReg = @selector(registerForDraggedTypes:);
            Method mReg = class_getInstanceMethod(cls, selReg);
            if (mReg) {
                IMP origReg = method_getImplementation(mReg);
                class_replaceMethod(cls, selReg, imp_implementationWithBlock(^void(id selfObj, NSArray<NSPasteboardType> *types) {
                    NSMutableSet *combined = [NSMutableSet setWithArray:types];
                    [combined addObjectsFromArray:vd_extraDraggedTypes()];
                    ((void(*)(id, SEL, NSArray*))origReg)(selfObj, selReg, [combined allObjects]);
                }), method_getTypeEncoding(mReg));
            }

            SEL selEnt = @selector(draggingEntered:);
            Method mEnt = class_getInstanceMethod(cls, selEnt);
            if (mEnt) {
                IMP origEnt = method_getImplementation(mEnt);
                class_replaceMethod(cls, selEnt, imp_implementationWithBlock(^NSDragOperation(id selfObj, id<NSDraggingInfo> sender) {
                    if (vd_shouldInterceptDrag([sender draggingPasteboard])) {
                        NSDictionary *dragOn = @{ @"type": @"dragstate", @"active": @YES };
                        vd_emitPayload(dragOn);
                        return NSDragOperationCopy;
                    }
                    if (origEnt) {
                        return ((NSDragOperation(*)(id, SEL, id))origEnt)(selfObj, selEnt, sender);
                    }
                    return NSDragOperationNone;
                }), method_getTypeEncoding(mEnt));
            }

            SEL selUpd = @selector(draggingUpdated:);
            Method mUpd = class_getInstanceMethod(cls, selUpd);
            if (mUpd) {
                IMP origUpd = method_getImplementation(mUpd);
                class_replaceMethod(cls, selUpd, imp_implementationWithBlock(^NSDragOperation(id selfObj, id<NSDraggingInfo> sender) {
                    if (vd_shouldInterceptDrag([sender draggingPasteboard])) {
                        return NSDragOperationCopy;
                    }
                    if (origUpd) {
                        return ((NSDragOperation(*)(id, SEL, id))origUpd)(selfObj, selUpd, sender);
                    }
                    return NSDragOperationNone;
                }), method_getTypeEncoding(mUpd));
            }

            SEL selExt = @selector(draggingExited:);
            Method mExt = class_getInstanceMethod(cls, selExt);
            if (mExt) {
                IMP origExt = method_getImplementation(mExt);
                class_replaceMethod(cls, selExt, imp_implementationWithBlock(^void(id selfObj, id<NSDraggingInfo> sender) {
                    NSDictionary *dragOff = @{ @"type": @"dragstate", @"active": @NO };
                    vd_emitPayload(dragOff);
                    if (origExt) {
                        ((void(*)(id, SEL, id))origExt)(selfObj, selExt, sender);
                    }
                }), method_getTypeEncoding(mExt));
            }

            SEL selPerf = @selector(performDragOperation:);
            Method mPerf = class_getInstanceMethod(cls, selPerf);
            if (mPerf) {
                IMP origPerf = method_getImplementation(mPerf);
                class_replaceMethod(cls, selPerf, imp_implementationWithBlock(^BOOL(id selfObj, id<NSDraggingInfo> sender) {
                    if (vd_shouldInterceptDrag([sender draggingPasteboard])) {
                        vd_handleDrop(sender);
                        return YES;
                    }
                    if (origPerf) {
                        return ((BOOL(*)(id, SEL, id))origPerf)(selfObj, selPerf, sender);
                    }
                    return NO;
                }), method_getTypeEncoding(mPerf));
            }

            SEL selSub = @selector(didAddSubview:);
            Method mSub = class_getInstanceMethod(cls, selSub);
            if (mSub) {
                IMP origSub = method_getImplementation(mSub);
                class_replaceMethod(cls, selSub, imp_implementationWithBlock(^void(id selfObj, NSView *subview) {
                    if (origSub) {
                        ((void(*)(id, SEL, NSView*))origSub)(selfObj, selSub, subview);
                    }
                    vd_hookView(subview);
                }), method_getTypeEncoding(mSub));
            }
        }
    }

    [view registerForDraggedTypes:vd_extraDraggedTypes()];

    for (NSView *sub in view.subviews) {
        vd_hookView(sub);
    }
}

static napi_value vd_install(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value args[2];
    if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc < 2) {
        napi_throw_type_error(env, NULL, "Expected 2 arguments: nativeHandleBuffer and callback");
        return NULL;
    }

    void *bufData = NULL;
    size_t bufLength = 0;
    if (napi_get_buffer_info(env, args[0], &bufData, &bufLength) != napi_ok || bufLength < sizeof(void*)) {
        napi_throw_type_error(env, NULL, "First argument must be a Buffer containing a native view pointer");
        return NULL;
    }

    NSView *rootView = *(__unsafe_unretained NSView * const *)bufData;

    if (gTsfn != NULL) {
        napi_release_threadsafe_function(gTsfn, napi_tsfn_abort);
        gTsfn = NULL;
    }

    napi_value workName;
    napi_create_string_utf8(env, "vd-file-promise-tsfn", NAPI_AUTO_LENGTH, &workName);

    napi_create_threadsafe_function(env, args[1], NULL, workName, 0, 1, NULL, NULL, NULL, vd_callJs, &gTsfn);

    dispatch_async(dispatch_get_main_queue(), ^{
        NSWindow *win = rootView.window;
        NSView *target = win ? win.contentView : nil;
        if (!target) {
            target = rootView;
        }
        vd_hookView(target);
    });

    return NULL;
}

static napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor desc = { "install", 0, vd_install, 0, 0, 0, napi_default, 0 };
    napi_define_properties(env, exports, 1, &desc);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
