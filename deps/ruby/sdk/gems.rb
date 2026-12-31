require "rbconfig"

sdk = __dir__
symbols = "-Wl,--allow-undefined-file=#{sdk}/symbols"
{
  "CC" => "wasm-cc", "CXX" => "wasm-c++", "CPP" => "wasm-cc -E", "AR" => "ar", "RANLIB" => "ranlib", "NM" => "nm", "STRIP" => "strip",
  "LDSHARED" => "#{sdk}/link-extension wasm-cc", "LDSHAREDXX" => "#{sdk}/link-extension wasm-c++",
  "CFLAGS" => "-O2 -mno-simd128", "CXXFLAGS" => "-O2 -mno-simd128", "cflags" => "-O2 -mno-simd128", "cxxflags" => "-O2 -mno-simd128",
  "CPPFLAGS" => "-D_GNU_SOURCE -I#{sdk}/libraries/include", "cppflags" => "",
  "optflags" => "-O2", "warnflags" => "", "LDFLAGS" => "-L#{sdk}/libraries", "DLDFLAGS" => "", "DLDLIBS" => "", "LIBS" => "", "MAINLIBS" => "",
  "LIBRUBYARG" => symbols, "LIBRUBYARG_SHARED" => "", "LIBRUBYARG_STATIC" => symbols,
  "rubyhdrdir" => "#{sdk}/include", "rubyarchhdrdir" => "#{sdk}/include/#{RbConfig::CONFIG["arch"]}"
}.each { |name, value| [RbConfig::CONFIG, RbConfig::MAKEFILE_CONFIG].each { |config| config[name] = value.dup } }

module Gem
  COMPILED_HERE = %w[ffi google-protobuf nokogiri prism sqlite3].freeze
  EXTENSION_ARGUMENTS = { "ffi" => %w[--enable-system-libffi --enable-libffi-alloc], "nokogiri" => %w[--use-system-libraries], "sqlite3" => %w[--enable-system-libraries] }.freeze
  COMPILED_BEFORE = File.join(__dir__, "extensions").freeze

  module Extensions
    def default_ext_dir_for(directory)
      File.join(directory, "extensions", "wasm32-wasip1-threads", ruby_api_version) unless directory == default_dir
    end

    def install_extension_in_lib = false

    def const_added(name)
      const_get(name).prepend(InstalledExtensions) if name == :Installer && !autoload?(name)
      super
    end
  end
  singleton_class.prepend(Extensions)

  module InstalledExtensions
    def build_extensions
      compiled = File.join(COMPILED_BEFORE, spec.full_name)
      return super unless build_args.empty?
      if File.directory?(compiled)
        FileUtils.rm_rf(spec.extension_dir)
        FileUtils.mkdir_p(File.dirname(spec.extension_dir))
        return File.symlink(compiled, spec.extension_dir)
      end
      @build_args = EXTENSION_ARGUMENTS.fetch(spec.name, [])
      super
    end
  end

  class Platform
    module CompiledHere
      def match_gem?(platform, name) = COMPILED_HERE.include?(name) ? [nil, RUBY].include?(platform) : super
    end
    singleton_class.prepend(CompiledHere)
  end

  module CompiledHere
    def default_force_ruby_platform = COMPILED_HERE.include?(name)
    def force_ruby_platform = super || COMPILED_HERE.include?(name)
  end

  module BundlerPreferences
    def const_added(name)
      const_get(name).extend(BundlerPreferences) if name == :Bundler && equal?(Object)
      const_get(name).prepend(CompiledHere) if self.name == "Bundler" && %i[Dependency ForcePlatform].include?(name) && !autoload?(name)
      super
    end
  end
  Object.extend(BundlerPreferences)
end
