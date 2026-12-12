Feature: SmartRx Data Entry Validation & Queue Workflow

  Scenario: Blank form submission is blocked with a clear validation message
    Given the SmartRx Data Entry screen is open
    When the assistant clicks Submit to Dispense Queue with empty required fields
    Then a validation error message is displayed on screen