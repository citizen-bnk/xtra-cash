sdk = `xcrun --sdk iphoneos --show-sdk-version 2>/dev/null`.strip

Pod::Spec.new do |s|
  s.name = 'XtraFold'
  s.version = '1.0.0'
  s.summary = 'Reports the active fold region to XTRA-CASH.'
  s.description = s.summary
  s.author = 'XTRA-CASH'
  s.homepage = 'https://xtra-cash.com'
  s.platform = :ios, '15.1'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  # Older build images still support window-size adaptation.
  if !sdk.empty? && Gem::Version.new(sdk) >= Gem::Version.new('27.1')
    s.pod_target_xcconfig = { 'SWIFT_ACTIVE_COMPILATION_CONDITIONS' => '$(inherited) XTRA_RESERVED_REGIONS' }
  end
end
