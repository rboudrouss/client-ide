require "json"
require "minitest"

class ClientIdeReporter < Minitest::AbstractReporter
  OUTPUT = $stdout.dup.tap { |output| output.sync = true }

  def prerecord(group, name) = report(name, group.instance_method(name).source_location, started: true)

  def record(result)
    failure = result.failures.find { |each| !each.is_a?(Minitest::Skip) }
    outcome = failure ? :failed : result.skipped? ? :skipped : :passed
    details = failure ? { message: failure.message, text: failure.message, trace: failure.backtrace } : {}
    report(result.name, result.source_location, outcome:, seconds: result.time, **details)
  end

  private

  def report(name, place, **result) = OUTPUT.puts("\u001e#{JSON.generate(places: [place], name:, **result)}")
end

def Minitest.plugin_client_ide_init(_options) = reporter << ClientIdeReporter.new
Minitest.extensions << "client_ide"
