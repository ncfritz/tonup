Pod::Spec.new do |s|
  s.name           = 'WatchLink'
  s.version        = '0.1.0'
  s.summary        = 'TU Capture and its Apple Watch app, over WatchConnectivity'
  s.description    = 'Commands from the watch in, the session state and replies out. Phone and watch only.'
  s.author         = ''
  s.homepage       = 'https://github.com/ncfritz/tonup'
  s.platforms      = { :ios => '18.0' }
  s.source         = { git: '' }
  s.static_framework = true
  s.frameworks     = 'WatchConnectivity'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
end
