// DeenQuest prayer alarms on iOS, through Apple's AlarmKit (iOS 26+).
//
// JS (src/lib/ios-alarms.ts) owns the schedule: it resolves every alarm the
// user set inside a prayer window to a clock time, exactly as Android does, and
// hands the next couple of weeks down here. This module only arms them. AlarmKit
// alarms ring like the Clock app's: on the lock screen, through Silent mode and
// Focus, until the user stops them, even with the app closed.
//
// Before iOS 26 everything here is a no-op ("unsupported"), and the app keeps
// to prayer notifications only.
//
// Bookkeeping: the IDs of the alarms we armed are kept in UserDefaults with
// their fire times, so a resync can cancel exactly ours. An alarm whose time has
// just passed may be ringing right now; a resync (the app opening) leaves those
// alone instead of silencing them.

import ExpoModulesCore
import SwiftUI
#if canImport(AlarmKit)
import AlarmKit
#endif

private let storeKey = "SalahAlarmKit.armed"
/// How long after its time an alarm counts as possibly still ringing.
private let ringingGrace: TimeInterval = 60 * 60

private func loadArmed() -> [String: Double] {
  (UserDefaults.standard.dictionary(forKey: storeKey) as? [String: Double]) ?? [:]
}

private func saveArmed(_ armed: [String: Double]) {
  UserDefaults.standard.set(armed, forKey: storeKey)
}

private func color(fromHex hex: String) -> Color {
  let clean = hex.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "")
  var rgb: UInt64 = 0
  Scanner(string: clean).scanHexInt64(&rgb)
  return Color(
    red: Double((rgb & 0xFF0000) >> 16) / 255.0,
    green: Double((rgb & 0x00FF00) >> 8) / 255.0,
    blue: Double(rgb & 0x0000FF) / 255.0
  )
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
struct SalahAlarmMeta: AlarmMetadata {}

@available(iOS 26.0, *)
private func describe(_ state: AlarmManager.AuthorizationState) -> String {
  switch state {
  case .authorized: return "authorized"
  case .denied: return "denied"
  case .notDetermined: return "notDetermined"
  @unknown default: return "notDetermined"
  }
}

@available(iOS 26.0, *)
private func configuration(
  title: String, stopLabel: String, tint: Color, at date: Date
) -> AlarmManager.AlarmConfiguration<SalahAlarmMeta> {
  let stop = AlarmButton(
    text: LocalizedStringResource(stringLiteral: stopLabel),
    textColor: .white,
    systemImageName: "stop.circle"
  )
  let alert = AlarmPresentation.Alert(
    title: LocalizedStringResource(stringLiteral: title),
    stopButton: stop,
    secondaryButton: nil,
    secondaryButtonBehavior: nil
  )
  let attributes = AlarmAttributes<SalahAlarmMeta>(
    presentation: AlarmPresentation(alert: alert),
    metadata: SalahAlarmMeta(),
    tintColor: tint
  )
  return AlarmManager.AlarmConfiguration<SalahAlarmMeta>(
    countdownDuration: nil,
    schedule: .fixed(date),
    attributes: attributes,
    stopIntent: nil,
    secondaryIntent: nil,
    sound: .default
  )
}

/// Cancels the alarms we armed earlier, keeping any that may be ringing now.
@available(iOS 26.0, *)
private func cancelOurs(keepRinging: Bool) -> [String: Double] {
  let now = Date().timeIntervalSince1970 * 1000
  var kept: [String: Double] = [:]
  for (id, t) in loadArmed() {
    let maybeRinging = t <= now && now - t < ringingGrace * 1000
    if keepRinging && maybeRinging {
      kept[id] = t
      continue
    }
    if let uuid = UUID(uuidString: id) {
      try? AlarmManager.shared.cancel(id: uuid)
    }
  }
  saveArmed(kept)
  return kept
}
#endif

public class SalahAlarmKitModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SalahAlarmKit")

    Function("isSupported") { () -> Bool in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) { return true }
      #endif
      return false
    }

    Function("authorizationStatus") { () -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        return describe(AlarmManager.shared.authorizationState)
      }
      #endif
      return "unsupported"
    }

    AsyncFunction("requestAuthorization") { () async throws -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        let current = AlarmManager.shared.authorizationState
        if current != .notDetermined { return describe(current) }
        do {
          return describe(try await AlarmManager.shared.requestAuthorization())
        } catch {
          return "denied"
        }
      }
      #endif
      return "unsupported"
    }

    // Replaces every alarm we armed with this list. `times` are epoch ms,
    // `titles` the matching alarm titles. Returns how many were armed, or -1
    // when the user hasn't allowed alarms.
    AsyncFunction("setAlarms") { (times: [Double], titles: [String], stopLabel: String, tintHex: String) async throws -> Int in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        guard AlarmManager.shared.authorizationState == .authorized else { return -1 }
        var armed = cancelOurs(keepRinging: true)
        let tint = color(fromHex: tintHex)
        let now = Date()
        var count = 0
        for (i, t) in times.enumerated() where i < titles.count {
          let date = Date(timeIntervalSince1970: t / 1000)
          if date <= now { continue }
          let id = UUID()
          do {
            _ = try await AlarmManager.shared.schedule(
              id: id,
              configuration: configuration(title: titles[i], stopLabel: stopLabel, tint: tint, at: date)
            )
            armed[id.uuidString] = t
            count += 1
          } catch {
            // One bad alarm must not stop the rest from being armed.
          }
        }
        saveArmed(armed)
        return count
      }
      #endif
      return 0
    }

    // A real alarm `seconds` from now, so the user can hear what prayer time
    // sounds like. Kept with the others, so the next resync clears it if unrung.
    AsyncFunction("testAlarm") { (seconds: Double, title: String, stopLabel: String, tintHex: String) async throws -> Bool in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        guard AlarmManager.shared.authorizationState == .authorized else { return false }
        let date = Date().addingTimeInterval(seconds)
        let id = UUID()
        do {
          _ = try await AlarmManager.shared.schedule(
            id: id,
            configuration: configuration(title: title, stopLabel: stopLabel, tint: color(fromHex: tintHex), at: date)
          )
          var armed = loadArmed()
          armed[id.uuidString] = date.timeIntervalSince1970 * 1000
          saveArmed(armed)
          return true
        } catch {
          return false
        }
      }
      #endif
      return false
    }

    AsyncFunction("cancelAll") { () async throws -> Void in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        _ = cancelOurs(keepRinging: false)
      }
      #endif
    }
  }
}
