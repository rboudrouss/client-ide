require "json"

class ClientIdeFormatter
  RSpec::Core::Formatters.register self, :example_started, :example_passed, :example_failed, :example_pending, :message, :dump_summary

  def initialize(output) = @output = output

  def example_started(notification) = report(notification, started: true)
  def example_passed(notification) = finish(notification, outcome: :passed)
  def example_pending(notification) = finish(notification, outcome: :skipped)

  def example_failed(notification)
    error = notification.exception
    finish(notification, outcome: :failed, message: error.message, text: notification.fully_formatted(1).strip, trace: error.backtrace, **compared(error))
  end

  def message(notification) = @output.puts(notification.message)
  def dump_summary(notification) = @output.puts(notification.totals_line)

  private

  def compared(error)
    return {} unless error.instance_of?(RSpec::Expectations::ExpectationNotMetError) && error.respond_to?(:expected)
    { expected: error.expected, actual: error.actual }.transform_values { |value| value.is_a?(String) ? value : value.inspect }
  end

  def finish(notification, **result) = report(notification, seconds: notification.example.execution_result.run_time, **result)

  def report(notification, **result)
    example = notification.example
    groups = example.example_group.parent_groups.reverse
    places = [*groups, example].map { |each| each.metadata.values_at(:absolute_file_path, :line_number) }
    @output.puts "\u001e#{JSON.generate(places:, name: example.description, **result)}"
  end
end
