import EventKit
import Foundation

let store = EKEventStore()
let semaphore = DispatchSemaphore(value: 0)

func requestAccess() -> Bool {
    var granted = false
    if #available(macOS 14.0, *) {
        store.requestFullAccessToEvents { ok, _ in
            granted = ok
            semaphore.signal()
        }
    } else {
        store.requestAccess(to: .event) { ok, _ in
            granted = ok
            semaphore.signal()
        }
    }
    semaphore.wait()
    return granted
}

func printPermissionError() {
    let msg = "Kalender-Zugriff verweigert. Bitte in Systemeinstellungen › Datenschutz & Sicherheit › Kalender für VoiceData Desktop erlauben.\n"
    FileHandle.standardError.write(msg.data(using: .utf8)!)
}

let args = CommandLine.arguments
let command = args.count > 1 ? args[1] : "list"

if command == "list" {
    if !requestAccess() {
        printPermissionError()
        exit(2)
    }
    let calendars = store.calendars(for: .event).filter { $0.allowsContentModifications }
    let defaultId = store.defaultCalendarForNewEvents?.calendarIdentifier
    
    let list: [[String: Any]] = calendars.map { cal in
        let isDefault = cal.calendarIdentifier == defaultId
        return [
            "id": cal.calendarIdentifier,
            "title": cal.title,
            "source": cal.source?.title ?? "",
            "isDefault": isDefault
        ]
    }.sorted { a, b in
        let aDef = (a["isDefault"] as? Bool) ?? false
        let bDef = (b["isDefault"] as? Bool) ?? false
        if aDef != bDef { return aDef }
        let aTitle = (a["title"] as? String) ?? ""
        let bTitle = (b["title"] as? String) ?? ""
        return aTitle < bTitle
    }
    
    do {
        let data = try JSONSerialization.data(withJSONObject: list, options: [])
        if let jsonStr = String(data: data, encoding: .utf8) {
            print(jsonStr)
        }
    } catch {
        exit(1)
    }
} else if command == "add" {
    var writeGranted = false
    if #available(macOS 14.0, *) {
        store.requestFullAccessToEvents { ok, _ in
            writeGranted = ok
            semaphore.signal()
        }
        semaphore.wait()
        if !writeGranted {
            store.requestWriteOnlyAccessToEvents { ok, _ in
                writeGranted = ok
                semaphore.signal()
            }
            semaphore.wait()
        }
    } else {
        store.requestAccess(to: .event) { ok, _ in
            writeGranted = ok
            semaphore.signal()
        }
        semaphore.wait()
    }
    
    if !writeGranted {
        printPermissionError()
        exit(2)
    }
    
    struct InputPayload: Decodable {
        struct Item: Decodable {
            let title: String
            let startEpochMs: Double
            let endEpochMs: Double
            let allDay: Bool
            let location: String
            let description: String
        }
        let calendarId: String?
        let events: [Item]
    }
    
    let inputData = FileHandle.standardInput.readDataToEndOfFile()
    guard let payload = try? JSONDecoder().decode(InputPayload.self, from: inputData) else {
        fputs("Ungültiges JSON auf stdin.\n", stderr)
        exit(1)
    }
    
    var calendar: EKCalendar? = nil
    if let calId = payload.calendarId, !calId.isEmpty {
        calendar = store.calendar(withIdentifier: calId)
        if calendar?.allowsContentModifications != true {
            calendar = nil
        }
    }
    if calendar == nil {
        calendar = store.defaultCalendarForNewEvents
        if calendar?.allowsContentModifications != true {
            calendar = store.calendars(for: .event).first(where: { $0.allowsContentModifications })
        }
    }
    
    guard let targetCalendar = calendar else {
        let msg = "Kein beschreibbarer Kalender in Apple Kalender gefunden.\n"
        FileHandle.standardError.write(msg.data(using: .utf8)!)
        exit(1)
    }
    
    var addedCount = 0
    do {
        for item in payload.events {
            let event = EKEvent(eventStore: store)
            event.calendar = targetCalendar
            event.title = item.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Termin" : item.title
            event.isAllDay = item.allDay
            event.startDate = Date(timeIntervalSince1970: item.startEpochMs / 1000.0)
            let rawEnd = item.endEpochMs
            let finalEnd = max(rawEnd, item.startEpochMs + 60_000)
            event.endDate = Date(timeIntervalSince1970: finalEnd / 1000.0)
            
            if !item.location.isEmpty {
                event.location = item.location
            }
            if !item.description.isEmpty {
                event.notes = item.description
            }
            
            try store.save(event, span: .thisEvent, commit: false)
            addedCount += 1
        }
        try store.commit()
        
        let result = ["added": addedCount, "calendarTitle": targetCalendar.title] as [String: Any]
        let outData = try JSONSerialization.data(withJSONObject: result, options: [])
        if let outStr = String(data: outData, encoding: .utf8) {
            print(outStr)
        }
    } catch {
        fputs("Fehler beim Speichern der Termine: \(error.localizedDescription)\n", stderr)
        exit(1)
    }
}
