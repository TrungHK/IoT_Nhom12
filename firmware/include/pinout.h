#ifndef PINOUT_H
#define PINOUT_H

// ESP32-S3 · LCD 1602 (I2C)
#define PIN_I2C_SDA         21
#define PIN_I2C_SCL          9
#define LCD_I2C_ADDR        0x27

// Hai RC522 dùng chung bus SPI và chân reset.
#define PIN_SPI_SCK         18
#define PIN_SPI_MISO        10
#define PIN_SPI_MOSI        11
#define PIN_RFID_ENTRY_SS    5
#define PIN_RFID_EXIT_SS     4
#define PIN_RFID_RST         2

// Servo thanh chắn (PWM)
#define PIN_SERVO_ENTRY     13
#define PIN_SERVO_EXIT      12

// Nút bấm mở barrier dự phòng (nối chân GPIO xuống GND khi dùng INPUT_PULLUP)
#define PIN_BTN_ENTRY       17
#define PIN_BTN_EXIT         8

// Chân OUT của bốn cảm biến hồng ngoại
#define PIN_IR_SLOT_1        6
#define PIN_IR_SLOT_2        7
#define PIN_IR_SLOT_3       15
#define PIN_IR_SLOT_4       16

#endif // PINOUT_H
