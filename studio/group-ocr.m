#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
int main(void) { @autoreleasepool {
    NSData *image = [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
    VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
    request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
    request.recognitionLanguages = @[@"zh-Hans", @"en-US"];
    request.usesLanguageCorrection = NO;
    request.usesCPUOnly = YES;
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithData:image options:@{}];
    if (![handler performRequests:@[request] error:nil]) return 1;
    NSMutableArray *lines = [NSMutableArray array];
    for (VNRecognizedTextObservation *row in request.results) {
        VNRecognizedText *item = [row topCandidates:1].firstObject;
        if (item.confidence >= 0.45) [lines addObject:item.string];
        if (lines.count == 80) break;
    }
    NSData *data = [NSJSONSerialization dataWithJSONObject:lines options:0 error:nil];
    [[NSFileHandle fileHandleWithStandardOutput] writeData:data];
    return 0;
} }
