#pragma once

#include <Arduino.h>
#include <Wire.h>

// LCD 1602 + PCF8574: P0=RS, P1=RW (luôn ghi), P2=E, P3=đèn, P4..7=D4..7.
class Lcd1602 {
    static constexpr uint8_t RS = 0x01;
    static constexpr uint8_t EN = 0x04;
    static constexpr uint8_t LIGHT = 0x08;
    uint8_t address = 0;

    // Gửi cả cạnh lên và cạnh xuống của E trong cùng một lần truyền I2C.
    bool send(uint8_t value, bool data = false, bool highOnly = false) {
        const uint8_t flags = LIGHT | (data ? RS : 0);
        const uint8_t hi = (value & 0xF0) | flags;
        const uint8_t lo = (value << 4) | flags;
        const uint8_t bytes[] = {hi, uint8_t(hi | EN), hi, lo, uint8_t(lo | EN), lo};
        const size_t count = highOnly ? 3 : sizeof(bytes);
        Wire.beginTransmission(address);
        const size_t written = Wire.write(bytes, count);
        const uint8_t error = Wire.endTransmission();
        if (error == 0 && written == count) return true;

        // Sau một lần ghi dở, LCD có thể đang chờ nửa byte còn lại.
        Serial.printf("[LCD] I2C 0x%02X error=%u bytes=%u/%u, reconnecting\n",
                      address, error, unsigned(written), unsigned(count));
        address = 0;
        Wire.end();
        return false;
    }

public:
    bool connected() const { return address != 0; }

    bool begin(uint8_t addr) {
        address = addr;
        return resync();
    }

    // Đồng bộ lại HD44780 kể cả khi PCF8574 vẫn ACK nhưng LCD đã mất pha.
    // Không tắt đèn nền hay xóa màn hình khi đang chạy.
    bool resync() {
        if (!connected() || !send(0x30, false, true)) return false;
        delay(5);
        if (!send(0x30, false, true)) return false;
        delayMicroseconds(150);
        if (!send(0x30, false, true)) return false;
        delayMicroseconds(150);
        if (!send(0x20, false, true)) return false;
        delayMicroseconds(150);
        // 4 bit, 2 dòng, tăng địa chỉ, bật hiển thị, bỏ dịch màn hình.
        if (!send(0x28) || !send(0x06) || !send(0x0C) || !send(0x02)) return false;
        delay(2);
        return true;
    }

    bool writeRow(uint8_t row, const char (&line)[17]) {
        if (!connected() || !send(row ? 0xC0 : 0x80)) return false;
        for (int i = 0; i < 16; ++i) {
            if (!send(line[i], true)) return false;
        }
        return true;
    }
};
