Pod::Spec.new do |s|
  s.name           = 'SalahAlarmKit'
  s.version        = '1.0.0'
  s.summary        = 'DeenQuest prayer alarms on iOS 26+ through AlarmKit'
  s.description    = 'Schedules fixed-time prayer alarms with AlarmKit; a no-op before iOS 26.'
  s.author         = 'DeenQuest'
  s.homepage       = 'https://github.com/AuvroIslam/DeenQuest'
  s.license        = 'MIT'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'

  # AlarmKit exists from iOS 26 only. Weak-linking keeps the app launching on
  # older iOS, where every call is guarded by #available and does nothing.
  s.weak_frameworks = 'AlarmKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.{h,m,mm,swift}'
end
